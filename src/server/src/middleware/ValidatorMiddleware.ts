import type { Request, Response, NextFunction } from 'express';
import { ServiceResponse } from '../types/ServiceResponse.ts';
import jwt from 'jsonwebtoken';
import config from '../config/config.ts';
import { fail } from '../helper/adminResponses.ts';

function authenticate(
	req: Request,
	res: Response,
	next: NextFunction,
	onFailure: (res: Response, message: string) => void
): void {
	const credentials = req.headers.authorization;
	if (!credentials) return onFailure(res, 'Access denied, no credentials');

	const parts = credentials.split(' ');
	if (parts[0] !== 'Bearer' || parts.length !== 2 || !parts[1]) {
		return onFailure(res, 'Access denied, authorization type must be Bearer');
	}

	try {
		const decoded = jwt.verify(parts[1], config.jwt.secret);
		if (typeof decoded !== 'object' || typeof decoded.sub !== 'string' || !decoded.sub.trim()) {
			throw new Error('Access token requires a user subject');
		}
		res.locals.user = decoded;
	} catch {
		return onFailure(res, 'Access denied');
	}

	next();
}

class ValidatorMiddleware {
	validateMethod(methods: string[]): (req: Request, res: Response, next: NextFunction) => void {
		return (req, res, next) => {
			if (!methods.includes(req.method)) {
				const response: ServiceResponse = new ServiceResponse;
				response.success = false;
				response.statusCode = 405,
				response.payload = {
					message: `${req.method} method is not allowed or implemented`
				};

				return void res.status(response.statusCode)
					.set("Allow", methods.join(','))
					.json(response.get());
			}
			next();
		}
	}

	validateAccessToken(req: Request, res: Response, next: NextFunction): void {
		authenticate(req, res, next, (response, message) => {
			const body: ServiceResponse = new ServiceResponse;
			body.success = false;
			body.statusCode = 401;
			body.payload = { message };
			response.status(body.statusCode)
				.set("WWW-Authenticate", 'Bearer realm="api"')
				.json(body.get());
		});
	}

	/** Access-token validation with the OpenAPI ErrorResponse envelope. */
	validateContractAccessToken = (req: Request, res: Response, next: NextFunction): void => {
		authenticate(req, res, next, (response, message) =>
			fail(response, 401, 'UNAUTHENTICATED', message));
	}

	/** Allows public reads while validating a token when the caller supplies one. */
	validateOptionalAccessToken = (req: Request, res: Response, next: NextFunction): void => {
		if (!req.headers["authorization"]) return next();
		this.validateAccessToken(req, res, next);
	};

	validateContentType(req: Request, res: Response, next: NextFunction): void {
		if (req.headers['content-type'] !== 'application/json') {
			const response = new ServiceResponse;
			response.success = false;
			response.statusCode = 415;
			response.payload = {
				message: 'Malformed Content-Type header; must be application/json'
			};
			return void res.status(response.statusCode).json(response.get());
		}
		next();
	}
}

export default new ValidatorMiddleware();
