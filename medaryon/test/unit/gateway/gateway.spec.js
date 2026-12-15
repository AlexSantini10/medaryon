"use strict";

process.env.JWT_SECRET = "test-secret";

const { ServiceBroker } = require("moleculer");
const GatewayService = require("../../../gateway/service");

describe("Gateway service", () => {
	const broker = new ServiceBroker({ logger: false });
	broker.createService(GatewayService);

	beforeAll(() => broker.start());
	afterAll(() => broker.stop());

	it("should start and register the gateway service", () => {
		expect(broker.getLocalService("gateway")).toBeDefined();
	});
});
