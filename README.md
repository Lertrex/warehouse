# Warehouse Management System

Full-stack warehouse management platform built with a React frontend and .NET microservices backend.

## Tech Stack

**Frontend**
- React 18 + TypeScript
- Vite (bundler)
- Tailwind CSS (styling)
- Recharts (charts & dashboards)
- Axios + SignalR (HTTP & real-time)
- React Router v6

**Backend — .NET 8 Microservices**
| Service | Responsibility |
|---------|----------------|
| `ApiGateway` | Reverse proxy / routing (Ocelot) |
| `AuthService` | JWT authentication & user management |
| `ProductService` | Product catalog CRUD |
| `InventoryService` | Stock tracking, consumers for events |
| `OrderService` | Order lifecycle |
| `ReportService` | Reporting & analytics |
| `NotificationService` | Event-driven notifications (MassTransit) |

**Infrastructure**
- Docker Compose
- PostgreSQL (per-service databases, initialized via `scripts/init-databases.sql`)
- RabbitMQ (message broker between services)
- Nginx (reverse proxy for frontend + API gateway)

## Project Structure

```
warehouse/
├── docker-compose.yml
├── nginx-host.conf
├── scripts/
│   └── init-databases.sql
├── frontend/               # React SPA
│   ├── src/
│   │   ├── components/     # Pages: Dashboard, Inventory, Orders, Products, Reports, Auth, Admin
│   │   ├── context/        # AuthContext
│   │   └── services/       # API client (axios)
│   ├── vite.config.ts
│   └── tailwind.config.js
└── services/
    ├── ApiGateway/
    ├── AuthService/
    ├── ProductService/
    ├── InventoryService/
    ├── OrderService/
    ├── ReportService/
    └── NotificationService/
```

## Getting Started

### Prerequisites
- Docker & Docker Compose
- Node.js 18+ (for local frontend dev)
- .NET 8 SDK (for local backend dev)

### Run with Docker

```bash
docker compose up --build
```

The app will be available at `http://localhost`.

### Frontend — local dev

```bash
cd frontend
npm install
npm run dev
```

### Backend — local dev

Each service is a standalone .NET 8 project. From any service directory:

```bash
dotnet run
```

Make sure a local PostgreSQL instance is running and the connection strings in `appsettings.json` are configured correctly.

## Environment Variables

Frontend environment variables live in `frontend/.env` (not committed). Copy from `.env.production` as a template:

```bash
cp frontend/.env.production frontend/.env
```

Backend connection strings are in each service's `appsettings.json`. Override for local dev using `appsettings.Development.json` (not committed).
