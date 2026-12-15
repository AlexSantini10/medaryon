# Medaryon

**An event-driven microservices platform for medical appointment management, built with Moleculer.js.**

[![CI](https://github.com/AlexSantini10/medaryon/actions/workflows/ci.yml/badge.svg)](https://github.com/AlexSantini10/medaryon/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/node-%3E%3D18.14-339933?logo=node.js&logoColor=white)
![Moleculer](https://img.shields.io/badge/moleculer-0.14-3CAFCE)
![NATS](https://img.shields.io/badge/transport-NATS-27AAE1)
![MySQL](https://img.shields.io/badge/db-MySQL%208-4479A1?logo=mysql&logoColor=white)
![Docker](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)
[![License: GPL v3](https://img.shields.io/badge/license-GPLv3-blue)](./LICENSE)

Medaryon covers the full lifecycle of a medical visit: user registration, doctor availability, appointment booking, payment, medical reports, notifications and audit logging. Each capability is an independent service, and services coordinate through domain events instead of direct calls.

---

## Highlights

- **Event-driven choreography.** A completed payment confirms the appointment, which in turn triggers notifications and audit entries, with no service calling another directly.
- **Independent, relocatable services.** The `NODE_SERVICES` variable selects which services run on a node, so the same codebase runs as a single process or as a distributed cluster.
- **Role-based access control.** JWT authentication (bcrypt-hashed passwords) with `patient`, `doctor` and `admin` roles and owner-or-admin checks.
- **Audit trail with redaction.** Every significant operation is recorded by the `logs` service; sensitive fields (passwords, tokens, secrets) are masked before storage.
- **Built-in observability.** Prometheus metrics (request counters, latency histograms, throughput and peak throughput per domain), plus node and stats endpoints.
- **Self-documenting API.** OpenAPI spec and Swagger UI generated automatically from the service definitions.
- **Container and Kubernetes ready.** Dockerfile, Compose files and a Kubernetes manifest are included.

---

## Architecture

```mermaid
flowchart LR
    client([HTTP client]) --> gw

    subgraph app[Moleculer cluster]
        gw[API gateway<br/>moleculer-web, JWT]
        subgraph svc[Domain services]
            users
            availability
            appointments
            payments
            reports
            notifications
            logs
            openapi
        end
        gw <-->|NATS transporter| svc
    end

    svc --> db[(MySQL)]
    prom[[Prometheus]] -.scrapes.-> gw
```

The gateway exposes every service under `/api` and authenticates requests. Services talk to each other over NATS, so any of them can be started, scaled or moved to another node independently. Infrastructure (MySQL, NATS, Traefik) is provided by [`side_services/`](./side_services/README.md).

### Service catalog

| Service | Responsibility | Notable endpoints / events |
|---|---|---|
| `users` | Registration, login, profile, password reset, roles | `POST /users`, `GET /me`; emits `users.user.created`, `users.user.deleted` |
| `availability` | Weekly time slots per doctor, slot checks | `GET /availability/check`, `GET /availability/doctor/:doctorId` |
| `appointments` | Booking, rescheduling, status transitions, soft and hard delete | `PUT /appointments/:id/status`, `GET /appointments/upcoming` |
| `payments` | Payment lifecycle, provider attachment, refunds | `PUT /payments/:id/paid`, `POST /payments/:id/refund` |
| `reports` | Doctor and patient reports with visibility control | `POST /reports/:appointmentId/doctor`, `PATCH /reports/:id/visibility` |
| `notifications` | Queue, delivery and retry bookkeeping for outgoing messages | `POST /notifications/:id/deliver`; reacts to domain events |
| `logs` | Audit log with sensitive-field redaction, stats and purge | `GET /logs`, `GET /logs/stats` |
| `openapi` | OpenAPI document and Swagger UI | `GET /api/docs`, `GET /api/openapi.json` |
| `gateway` | Routing, authentication, Prometheus metrics, node info | `GET /api/metrics`, `GET /api/nodes`, `GET /api/stats` |

### Event flow: booking and paying for an appointment

```mermaid
sequenceDiagram
    actor P as Patient
    participant GW as Gateway
    participant A as appointments
    participant PAY as payments
    participant N as notifications
    participant L as logs

    P->>GW: POST /appointments
    GW->>A: create (status: requested)
    P->>GW: PUT /payments/:id/paid
    GW->>PAY: markPaid
    PAY-->>A: event payments.payment.completed
    A->>A: requested -> confirmed
    A-->>N: event appointments.appointment.statusChanged
    A-->>L: event logs.record
    N->>N: queue confirmation message
```

Other flows follow the same pattern: deleting a user cascades to their appointments, availability, payments and reports; publishing a report notifies the patient; a failed payment updates the related appointment.

---

## Tech stack

| Layer | Technology |
|---|---|
| Runtime | Node.js >= 18.14 |
| Framework | Moleculer 0.14 (services, broker, events), moleculer-web (gateway) |
| Transport | NATS |
| Persistence | MySQL 8 via Sequelize (`moleculer-db`) |
| Security | JWT (`jsonwebtoken`), `bcrypt`, role checks, secret redaction in logs |
| Observability | `prom-client` (Prometheus), structured broker logging |
| API docs | OpenAPI via `@spailybot/moleculer-auto-openapi` |
| Testing | Jest (unit), Python stdlib E2E and stress tests |
| Quality | ESLint, GitHub Actions, `npm audit`, Dependabot |
| Infrastructure | Docker, Docker Compose, Kubernetes manifest, Traefik |

---

## Quick start

**Prerequisites:** Node.js >= 18.14, Docker with Compose.

```bash
# 1. Start MySQL, NATS and Traefik
cd side_services
docker-compose up -d

# 2. Start the application
cd ../medaryon
npm install
npm start

# 3. (optional) Run the end-to-end suite against the running API
cd ../python_test_e2e
python main.py
```

Configuration lives in `medaryon/.env` (database credentials, `TRANSPORTER`, `NODE_SERVICES`, `JWT_SECRET`). Set your own `JWT_SECRET`; the gateway refuses to start without one.

Once running:

| URL | Purpose |
|---|---|
| `http://localhost:3000/api/docs` | Swagger UI |
| `http://localhost:3000/api/openapi.yaml` | OpenAPI specification |
| `http://localhost:3000/api/metrics` | Prometheus metrics |
| `http://localhost:3000/api/nodes` | Cluster node information |

To run the application in containers instead: `docker-compose up --build -d` from `medaryon/`. For hot reload and the Moleculer REPL use `npm run dev`.

---

## Quality and engineering practices

- **Continuous integration** ([`ci.yml`](./.github/workflows/ci.yml)): lint and unit tests on Node 20 and 22, production dependency audit (`npm audit --omit=dev --audit-level=high`) and a Docker image build, with least-privilege workflow permissions and concurrency cancellation.
- **End-to-end tests**: an ordered Python suite exercising the real flow (register, login, availability, appointment, report, payment, log) against a live stack, with no third-party dependencies.
- **Load testing**: `stress_test.py` and `stress_v2.py` drive configurable concurrency and request counts and report mean latency, deviation, min/max and throughput.
- **Fail-fast configuration**: missing `JWT_SECRET` aborts startup rather than running unauthenticated.
- **Dependency hygiene**: security alerts handled through Dependabot updates and a pinned override for a vulnerable transitive package.

---

## Repository layout

```
.
├── medaryon/           Application: Moleculer services, gateway, Dockerfile, k8s manifest
│   ├── services/       users, availability, appointments, payments, reports, notifications, logs, openapi
│   ├── gateway/        API gateway, Prometheus metrics, node and stats actions
│   ├── mixins/         Shared service mixins (database)
│   └── test/           Jest unit tests
├── side_services/      MySQL, NATS and Traefik via Docker Compose, plus the SQL schema
├── python_test_e2e/    End-to-end and stress tests
└── .github/workflows/  CI pipeline
```

Each service follows the same structure: `service.js`, `actions/`, `events/`, `models/`, `utils/`.

| Folder | Documentation |
|---|---|
| [`medaryon/`](./medaryon/README.md) | Application setup, configuration, scripts |
| [`side_services/`](./side_services/README.md) | Infrastructure and database schema |
| [`python_test_e2e/`](./python_test_e2e/README.md) | E2E and stress testing |

---

## Roadmap

- Broaden unit and integration test coverage per service (today the E2E suite is the main safety net).
- Enable caching and a retry policy in the broker configuration, currently disabled by default.
- Integrate real delivery channels (email, push) behind the notifications service.
- Move configuration defaults and secrets fully out of version control.

---

## Author and license

Created by **Alex Santini**. Released under the [GNU GPL v3](./LICENSE).
