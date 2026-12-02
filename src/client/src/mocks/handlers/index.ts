import { adminUserHandlers } from "@/mocks/handlers/admin-users";
import { aiHandlers } from "@/mocks/handlers/ai";
import { authHandlers } from "@/mocks/handlers/auth";
import { activityDiscoveryHandlers } from "@/mocks/handlers/activity-discovery";
import { hubHandlers } from "@/mocks/handlers/hub";
import { profileHandlers } from "@/mocks/handlers/profile";
import { referenceHandlers } from "@/mocks/handlers/reference";
import { registrationHandlers } from "@/mocks/handlers/registrations";

/** One handler set for the browser worker (mock mode) and Vitest (msw/node). */
export const handlers = [
  ...authHandlers,
  ...activityDiscoveryHandlers,
  ...profileHandlers,
  ...adminUserHandlers,
  ...referenceHandlers,
  ...hubHandlers,
  ...aiHandlers,
  ...registrationHandlers,
];
