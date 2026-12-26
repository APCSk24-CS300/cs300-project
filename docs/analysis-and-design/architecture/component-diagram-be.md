# Backend Component Architecture

**Worker:** Trần Tôn Minh Kỳ<br>
**Reviewer(s):** Quách Thiên Lạc<br>
**Editor(s):** Trần Tôn Minh Kỳ

**Project:** myHCMUS  
**Container:** Backend REST API  
**Architecture Model:** C4 Model - Level 3 (Component Diagram)  
**Technology:** Node.js, Express 5, TypeScript, PostgreSQL, Gemini REST API  
**Last Updated:** December 26, 2026

---

## 1. Overview

This document describes the internal architecture of the myHCMUS Backend REST API using the Component Diagram from the C4 Model.

The backend is implemented as a modular monolith. Express composes the application and delegates requests to route modules. Route modules apply middleware and invoke controllers. Controllers translate HTTP requests and responses, while services contain business logic and repositories or clients handle external resources.

The currently implemented backend components are:

- **Application Composition:** Builds the Express application, registers routes, and starts the HTTP server.
- **Request Middleware:** Parses requests, validates methods and content types, verifies access tokens, limits AI requests, and handles errors.
- **Authentication API:** Exposes registration and login endpoints.
- **Authentication Controller:** Validates authentication input and maps service results to HTTP responses.
- **Authentication Service:** Hashes passwords, verifies credentials, creates JWT sessions, and coordinates authentication persistence.
- **Authentication Repository:** Reads and writes user, role, and role-specific records in PostgreSQL.
- **AI API:** Exposes the authenticated student-assistant prompt endpoint.
- **AI Controller:** Validates prompt payloads and maps AI service results to HTTP responses.
- **Hub Routes / Controller / Service / Repository:** University Services Hub (UC-07). Routes check the token and the `hub.services.read` or `hub.services.manage` permission; the controller maps HTTP (ETag, If-Match); the service applies the hub rules; the repository writes each link change and its AuditLog row in one transaction.
- **AI Service:** Applies assistant business rules, conversation shaping, safety responses, and failure handling.
- **LLM Client:** Hides the provider-specific Gemini HTTP protocol behind the `LLMClient` interface.
- **Database Connection:** Owns the PostgreSQL connection pool used by repositories.
- **Shared Response and Validation Support:** Provides request types, response objects, validation helpers, and HTTP error response factories.
- **Activity and Registration Components:** Public/discovery routes, manager activity workflows, and student registration routes delegate through services and repositories for activity data, sessions, capacity, waitlists, and eligibility.
- **Calendar, Participation, and Notification Components:** Calendar routes, participation history/review flows, notices, and notifications expose read/write workflows through dedicated services and repositories.
- **Reporting and Administrative Components:** Admin/configuration, user/role, reference-data, import/export, attendance, and reporting routes use scoped services and repositories.
- **Request, Evidence, and Training-Score Components:** Request filing/review, evidence lifecycle, and training-policy/score routes implement the Function 7–10 workflows with service and repository boundaries.

The diagram summarizes the original authentication, AI assistant, hub, middleware, and persistence boundaries. It is not an exhaustive route catalog: the current `src/server/src/routes/` directory also contains activity, registration, calendar, participation, notification, administrative, reporting, request/evidence, and training-score modules. The component names in the diagram are representative architecture patterns, not a claim that the later functional modules do not exist.

## 2. Level 3 - Backend Component Diagram

The following diagram illustrates the internal components of the Backend REST API and its dependencies on the Database container, the frontend application, and the external AI API.

```mermaid
flowchart LR
    Frontend["Frontend Application"]

    subgraph Backend["myHCMUS Backend REST API - Express / TypeScript"]
        subgraph Composition["Application Composition"]
            Server["HTTP Server<br/>src/index.ts"]
            App["Express Application Factory<br/>createApp()"]
            Config["Configuration<br/>config.ts"]
        end

        subgraph Middleware["Request Middleware"]
            Parser["JSON Parser and Request Logging<br/>body-parser / morgan"]
            Validator["Request Validator<br/>method, content type, JWT"]
            RateLimit["AI Rate Limiter<br/>10 requests per user per minute"]
            ErrorHandling["Error and Fallback Handlers<br/>errorHandler / route callbacks"]
        end

        subgraph Auth["Authentication Components"]
            AuthRoutes["Authentication Routes<br/>/api/auth/register<br/>/api/auth/login"]
            AuthController["Authentication Controller<br/>AuthController"]
            AuthService["Authentication Service<br/>AuthService"]
            AuthRepository["Authentication Repository<br/>AuthRepository"]
        end

        subgraph Assistant["AI Assistant Components"]
            AIRoutes["AI Route<br/>/api/ai/prompt"]
            AIController["AI Controller<br/>AIController"]
            AIService["AI Service<br/>AIService"]
            LLMPort["LLM Client Port<br/>LLMClient interface"]
            GeminiClient["Gemini Client Adapter<br/>GeminiClient"]
        end

        subgraph Hub["University Services Hub Components"]
            HubRoutes["Hub Routes<br/>/api/v1/hub/services<br/>/api/v1/admin/services"]
            HubController["Hub Controller<br/>HubController"]
            HubService["Hub Service<br/>HubService"]
            ServiceLinkRepository["Service Link Repository<br/>ServiceLinkRepository (+ AuditLog)"]
            RequirePermission["Permission Check<br/>createRequirePermission"]
        end

        subgraph Shared["Shared Support"]
            Types["Domain and Request Types<br/>PromptRequest / UserRegistrationData"]
            Responses["Service Responses and HTTP Factories<br/>ServiceResponse / generate*Response"]
            Helpers["Validation and System Prompt Helpers<br/>validatePromptRequest / aiSystemPrompt"]
        end

        subgraph Persistence["Persistence"]
            DbConnection["Database Connection Pool<br/>DbConnection"]
        end

        Server --> App
        App --> Config
        App --> Parser
        App --> AuthRoutes
        App --> AIRoutes
        App --> HubRoutes
        App --> ErrorHandling

        AuthRoutes --> Validator
        AuthRoutes --> AuthController
        AIRoutes --> Validator
        AIRoutes --> RateLimit
        AIRoutes --> AIController
        HubRoutes --> Validator
        HubRoutes --> RequirePermission
        HubRoutes --> HubController
        HubController --> HubService
        HubController --> Responses
        HubService --> ServiceLinkRepository
        ServiceLinkRepository --> DbConnection

        AuthController --> AuthService
        AuthController --> AuthRepository
        AuthController --> Responses
        AuthService --> AuthRepository
        AuthService --> Responses
        AuthService --> Config

        AIController --> AIService
        AIController --> Helpers
        AIController --> Responses
        AIService --> LLMPort
        AIService --> Responses
        AIService --> Helpers
        LLMPort -. "Implemented by" .-> GeminiClient
        App --> GeminiClient

        AuthRepository --> DbConnection
        Validator --> Config
        DbConnection --> Config
        AuthController --> Types
        AuthService --> Types
        AIController --> Types
        AIService --> Types
        ErrorHandling --> Responses
    end

    Database[(Database)]
    Gemini["External AI API (Google Gemini)"]

    Frontend -. "Development-only; mock services; local HTTP when enabled" .-> App
    DbConnection -->|"SQL queries and transactions"| Database
    GeminiClient -->|"HTTPS generateContent"| Gemini

    classDef entry fill:#E8F1FD,stroke:#2864A0,color:#18385B,stroke-width:1.5px;
    classDef component fill:#176B91,stroke:#104D68,color:#FFFFFF,stroke-width:1.5px;
    classDef support fill:#D9EEF7,stroke:#176B91,color:#18385B,stroke-width:1.5px;
    classDef datastore fill:#D9EEF7,stroke:#176B91,color:#18385B,stroke-width:1.5px;
    classDef external fill:#EDF0F2,stroke:#64748B,color:#263445,stroke-width:1.5px;

    class Server,App entry;
    class Parser,Validator,RateLimit,ErrorHandling,AuthRoutes,AuthController,AuthService,AuthRepository,AIRoutes,AIController,AIService,LLMPort,GeminiClient,HubRoutes,HubController,HubService,ServiceLinkRepository,RequirePermission component;
    class Config,Types,Responses,Helpers,DbConnection support;
    class Database datastore;
    class Frontend,Gemini external;
```

Solid arrows represent direct runtime dependencies. Dashed arrows represent an abstraction, implementation, or development-only relationship. The frontend application and external AI API are outside the backend container; the Database is a container of the myHCMUS system.

## 3. Relationship Notes

- `createApp()` is the composition root. It creates the Gemini client and AI service, registers both route modules, and installs global fallback handlers.
- `index.ts` starts the HTTP server by calling `createApp()` and owns graceful shutdown.
- Authentication routes validate HTTP method and content type before invoking the authentication controller.
- The AI route validates method, access token, and content type, then applies the in-memory per-user rate limiter before invoking the AI controller.
- Controllers own HTTP concerns. They validate endpoint-specific payloads, call services, and serialize `ServiceResponse` objects.
- Authentication currently uses `AuthRepository` directly in `AuthController` for duplicate checks and through `AuthService` for registration and login operations.
- `AuthService` hashes passwords with bcrypt, verifies credentials, and signs JWT access tokens using configured secrets.
- `AuthRepository` uses the shared PostgreSQL pool and wraps user registration inserts in a database transaction.
- `AIService` depends on the `LLMClient` interface rather than Gemini-specific code. This allows tests to inject a fake client and keeps provider details in `GeminiClient`. `createApp()` supplies the configured client implementation.
- AI provider failures are converted to a generic `503` response. Quota failures additionally produce a `Retry-After` value.
- Shared response factories and validation helpers keep endpoint error shapes consistent.
- The backend is the authorization boundary for protected API operations. The frontend does not access PostgreSQL directly.

## 4. Component Descriptions

### 4.1 Application Composition

**Location:** `src/server/src/index.ts`, `src/server/src/app.ts`

**Responsibility:** Builds the Express application, configures global middleware, registers API routes, exposes health and root callbacks, and starts the HTTP listener.

`createApp()` accepts an optional `LLMClient` and quiet logging option so integration tests can replace the production Gemini adapter without changing application wiring.

### 4.2 Request Middleware

**Location:** `src/server/src/middleware/`

**Responsibility:** Provides cross-cutting HTTP behavior.

- `ValidatorMiddleware` checks allowed HTTP methods, exact JSON content type, and Bearer JWT access tokens.
- `RateLimitMiddleware` tracks prompt requests per authenticated user in a fixed in-memory window.
- `errorHandler` and route callbacks produce consistent responses for unexpected errors, missing routes, health checks, and the root endpoint.
- `body-parser` and `morgan` provide JSON parsing and optional request logging.

### 4.3 Authentication Components

**Location:** `src/server/src/routes/AuthRoute.ts`, `controllers/AuthController.ts`, `services/AuthService.ts`, `repositories/AuthRepository.ts`

**Responsibility:** Implements student registration and login.

The controller checks required input and coordinates duplicate email and phone checks. The service creates user identifiers, hashes passwords, persists new users, verifies login credentials, and returns signed JWT tokens. The repository executes PostgreSQL queries for users, roles, and role-specific records.

### 4.4 AI Assistant Components

**Location:** `src/server/src/routes/AIRoute.ts`, `controllers/AIController.ts`, `services/AIService.ts`, `clients/`

**Responsibility:** Provides the authenticated `/api/ai/prompt` endpoint.

The controller validates the prompt body and delegates to `AIService`. The service combines conversation history with the current message, applies the system prompt, converts blocked content to a safe response, and normalizes provider failures. `GeminiClient` is the provider adapter and is the only component that knows the Gemini URL, request format, and provider response format.

### 4.5 Shared Support

**Location:** `src/server/src/types/`, `src/server/src/helper/`, `src/server/src/services/`

**Responsibility:** Defines request and domain shapes, response envelopes, endpoint validation, system prompts, and HTTP error response factories. The system prompt is implemented in `services/aiSystemPrompt.ts`.

These components support the route, controller, and service layers but do not own transport, business orchestration, or persistence.

### 4.6 Persistence

**Location:** `src/server/src/connections/db.ts`

**Responsibility:** Creates the PostgreSQL `Pool` from environment-backed configuration and supplies connections to repositories.

The connection component is deliberately kept below the repository boundary. Controllers and services do not issue SQL directly.

## 5. Implementation Boundaries and Open Decisions

- The backend now contains authentication, AI assistant, hub, activity/registration, administrative/reporting, participation, notification, request/evidence, and training-score components. The Level 3 diagram remains a boundary-oriented example and should be cross-checked with the route inventory for future implementation changes.
- `RateLimitMiddleware` stores counters in process memory. It is suitable for the current phase but would need shared storage or a dedicated rate-limiting service for multiple backend instances.
- `AuthRepository` is named `InMemoryAuthRepository` in the source for historical reasons, but its current implementation uses PostgreSQL through `DbConnection`.
- The database connection module supplies PostgreSQL pools to authentication and business repositories under their respective repository boundaries.
- The Gemini provider is isolated behind `LLMClient`, so replacing the provider should not require changing controllers or `AIService`.
- The final deployment topology for the backend, PostgreSQL, file storage, and notification delivery remains a separate deployment-diagram concern.
