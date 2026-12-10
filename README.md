# Equipment Management System

A full-stack application for managing equipment, bookings, fault reports and maintenance, built with a strong focus on software testing.


## Software & Runtime

* **Operating System:** 64-bit macOS, Linux, or Windows
* **Node.js:** v22.x, v24.x, or v26.x+
* **Package Manager:** npm v10+
* **Container Runtime:** Docker Desktop
* **Browser:** Chrome, Chromium, or Edge


## Features

- Equipment inventory and status tracking
- Equipment booking
- Fault reporting
- Maintenance management
- Reporting
- User authentication and roles
- Data management

## Tech stack

| Area | Tools |
| --- | --- |
| Frontend | React |
| Backend | Node.js, PostgreSQL, JWT authentication, bcrypt |
| Unit and integration testing | Jest |
| Behaviour-driven testing | Cucumber |
| End-to-end testing | Cypress |
| Performance testing | Apache JMeter |
| CI | GitHub Actions |

## Project structure

```
.
├── .github/workflows/               # CI, BDD, Cypress and compatibility pipelines
├── equipment-management-frontend/
│   └── src/
│       ├── components/
│       ├── lib/                     # API client
│       ├── pages/
│       └── test/                    # Frontend tests
└── equipment-management-system/     # Backend
    ├── cypress/                     # End-to-end tests
    ├── src/
    │   ├── config/
    │   ├── controllers/
    │   ├── database/                # Connection, migrations, seed
    │   ├── middleware/
    │   ├── models/
    │   ├── repositories/
    │   ├── routes/
    │   ├── services/
    │   ├── utils/
    │   └── validators/
    └── test/
        ├── BlackBox/                # Cucumber features and step definitions
        ├── integration/
        ├── performance/             # JMeter plans
        ├── reliability/
        ├── security/
        └── unit/
```

## Getting started

### Prerequisites

- Node.js and npm
- Docker (for PostgreSQL)
- Apache JMeter (only for performance tests)

### Backend

```bash
cd equipment-management-system
npm install
docker compose up -d
node src/database/migrate.js
node src/database/seed.js
node src/server.js
```

### Environment variables

Create `equipment-management-system/.env` with the following before running the migration, seed and server commands:

```dotenv
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/equipment_management
DB_SSL=false
JWT_SECRET=replace-with-a-random-string-of-at-least-32-characters
JWT_EXPIRES_IN=1h
BCRYPT_ROUNDS=12
CORS_ORIGIN=http://localhost:5173
LOG_LEVEL=info
```

### Frontend

```bash
cd equipment-management-frontend
npm install
npm run dev
```

## Testing

Run these from `equipment-management-system/`. Docker needs to be running for tests that use PostgreSQL.

```bash
npx jest test/unit            # Unit tests
npx jest test/integration     # Integration tests
npx jest test/security        # Security tests
npx jest test/reliability     # Reliability tests
npx cucumber-js               # BDD scenarios
npx cypress run               # End-to-end tests (start the app first)
```

JMeter plans for smoke, load, stress, spike and booking race-condition testing are in `test/performance/plans/`.

For frontend tests:

```bash
cd equipment-management-frontend
npx jest
```