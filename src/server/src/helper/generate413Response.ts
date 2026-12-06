import { ServiceResponse } from "../types/ServiceResponse.ts";

/** The request body is larger than the endpoint accepts. */
export function generate413Response(message: string = 'Request body is too large'): ServiceResponse {
	const response: ServiceResponse = new ServiceResponse;
	response.success = false;
	response.statusCode = 413;
	response.payload = { message: message };

	return response;
}
