import { describe, expect, it } from "vitest";
import { createSelfAndGiverFulfillmentPort } from "./fulfillment.js";

const port = createSelfAndGiverFulfillmentPort();

describe("createSelfAndGiverFulfillmentPort", () => {
    it("is deterministic: same request yields identical plan", () => {
        const req = {
            listingPhysicals: { sizeClass: "car_fit" as const, stairs: "none" as const, carryCrew: "one_person" as const },
            origin: { lat: 37.77, lng: -122.42 },
            distanceMeters: 2_000,
            userPhysics: { vehicle: "compact_car" as const }
        };
        const a = port.estimateBestPlan(req);
        const b = port.estimateBestPlan(req);
        expect(a).toEqual(b);
        expect(a.id).toBe(b.id);
    });

    it("marks plans infeasible when user physics floors are violated", () => {
        const truckListing = {
            listingPhysicals: { sizeClass: "truck_required" as const },
            origin: { lat: 37.77, lng: -122.42 },
            userPhysics: { vehicle: "compact_car" as const }
        };
        const plan = port.estimateBestPlan(truckListing);
        expect(plan.feasible).toBe(false);
        expect(plan.blockers.length).toBeGreaterThan(0);
    });

    it("keeps plans feasible when physics allow them and charges effort for hard moves", () => {
        const easy = port.estimateBestPlan({
            listingPhysicals: { sizeClass: "hand_carry" as const, stairs: "none" as const },
            origin: { lat: 37.77, lng: -122.42 },
            userPhysics: { vehicle: "walk" as const }
        });
        expect(easy.feasible).toBe(true);
        expect(easy.userEffortScore).toBeLessThan(0.5);
        expect(easy.totalFeeCents).toBe(0);
        expect(easy.summary).toBeTruthy();

        const hard = port.estimateBestPlan({
            listingPhysicals: { sizeClass: "truck_required" as const, carryCrew: "two_person" as const, stairs: "up" as const },
            origin: { lat: 37.77, lng: -122.42 },
            distanceMeters: 30_000,
            userPhysics: { vehicle: "truck" as const, carryCrew: "partner" as const, stairsTolerance: "any" as const }
        });
        expect(hard.feasible).toBe(true);
        expect(hard.userEffortScore).toBeGreaterThan(easy.userEffortScore);
    });

    it("never emits outside the documented vocabulary bounds", () => {
        const plan = port.estimateBestPlan({
            listingPhysicals: {},
            origin: {},
            userPhysics: {}
        });
        expect(plan.feasible).toBe(true);
        expect(plan.userEffortScore).toBeGreaterThanOrEqual(0);
        expect(plan.userEffortScore).toBeLessThanOrEqual(1);
        expect(plan.totalFeeCents).toBeGreaterThanOrEqual(0);
        expect(plan.legs.length).toBeGreaterThan(0);
    });
});
