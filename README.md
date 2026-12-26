# PharmIQ

**AI-Powered Medicine Discovery, Prescription Extraction, and Pharmacy Inventory & Billing Platform**

---

## 1. Project Overview and Abstract

**PharmIQ** is a full-stack healthcare technology platform built to connect patients with verified nearby pharmacies using AI-assisted prescription extraction, formulation-level medicine matching, real-time pharmacy inventory management, POS billing, and administrative governance.

Unlike generic delivery or booking apps, PharmIQ operates strictly as an **accurate medicine discovery, price comparison, and pharmacy operations platform** with pharmacist-in-the-loop safety. It enforces a strict three-role architecture (`PATIENT`, `PHARMACY_OWNER`, and `ADMIN`), isolates location data per role, ensures private storage of uploaded prescription documents, and guarantees that automated OCR never fabricates medicines or autonomously approves dispensing.

---

## 2. Problem Statement

Patients frequently struggle to locate prescribed medicines across local pharmacies:

- Handwritten or complex prescriptions are difficult for patients to read and search accurately.
- Patients often visit multiple pharmacies before finding all required formulations and exact strengths in stock.
- Unverified medicine substitutions (mismatching strength, dosage form, or release mechanism) create serious clinical risks.
- Small and mid-sized pharmacies lack integrated inventory tracking, bulk CSV onboarding, atomic POS billing, and real-time sales analytics connected directly to local patient discovery.

---

## 3. Proposed Solution

PharmIQ bridges the gap between patients, local pharmacies, and platform regulators through:

1. **Privacy-First AI Prescription OCR & Verification:** Patients capture or upload prescription images/PDFs; the AI extraction pipeline isolates only medicine-related fields (stripping patient/doctor personal identifiers), assigns confidence scores, flags unclear entries as `Needs verification`, and mandates human confirmation before any pharmacy search executes.
2. **Formulation-Accurate Discovery & Comparison:** Verified searches match against a normalised reference medicine catalogue using active ingredient, strength, dosage form, route, release mechanism, and combination ingredients—sorting verified nearby pharmacies by distance, price, or stock availability.
3. **Pharmacy Owner Operations & Atomic POS Billing:** Verified pharmacies manage real-time inventory (single-entry or bulk CSV import), generate GST-aware customer bills with row-locked database transactions and idempotency protection, track stock movements, and review Daily, Weekly, and Monthly sales analytics.
4. **Administrative Governance:** Platform admins review pharmacy licence documents, approve or reject pharmacy registrations (`PENDING` / `APPROVED` / `REJECTED`), curate the verified medicine catalogue, audit sensitive actions, and monitor API/OCR health.

---

## 4. Key Features

- **Strict 3-Role RBAC:** `PATIENT`, `PHARMACY_OWNER`, and `ADMIN` enforced across FastAPI dependencies and frontend routes.
- **Role-Isolated Geolocation & Interactive Map Selection:** Global top-bar location selector with GPS detection (on explicit user action), locality search, interactive map picker, and strict separation between patient search coordinates, pharmacy business coordinates, and admin filters.
- **3-Step Prescription Discovery Workflow:** Upload/Camera Capture -> AI Medicine Extraction & Patient Verification -> Nearby Pharmacy Availability Lookup.
- **POS Billing with Atomic Stock Deduction:** Customer billing with real-time stock validation, automatic inventory deduction on committed sales, stock movement ledger, and invoice generation.
- **Real-Time Sales Analytics:** Separate Daily, Weekly, and Monthly tabs backed strictly by persisted bill transactions (top/least-selling brands, medicine-wise sales, stock remaining).
- **Bulk CSV Inventory Import:** Multi-row inventory ingestion with row-level validation diagnostics.
- **Private Signed File Vault:** Uploaded prescriptions and pharmacy licences stored privately outside public static routes.

---

## 5. Patient Module

- **Registration & Authentication:** JWT access + refresh token authentication without pre-login GPS prompts.
- **Global Top Location Selector:** Use current GPS location, search city/locality/PIN code, or pick coordinates on an interactive map; saved independently under the patient profile.
- **Upload Prescription (Camera / Image / PDF):**
  - Supports browser camera capture (`Take Photo`), mobile Expo camera/gallery, and JPG/JPEG/PNG/PDF upload.
  - Extracts strictly medicine-related details (`medicine_name`, `brand_name`, `strength`, `dosage_form`, `quantity`).
  - Presents the **Verify Your Medicines** confirmation screen before any pharmacy lookup occurs.
- **Manual Medicine Search:** Search by medicine name, brand, or active composition without needing a prescription.
- **Nearby Availability Comparison:** Filter pharmacies by price, distance, and in-stock status; distinguishes stock freshness labels and flags exact vs. alternative formulations separately.

---

## 6. Pharmacy Owner Module

- **Pharmacy Registration & Verification Lifecycle:** Submit pharmacy details, business location, and drug licence document; live status tracking (`PENDING`, `APPROVED`, `REJECTED` with rejection reason).
- **Inventory Management:** Searchable inventory with unit pricing, GST rates, stock quantities, low-stock alerts, manual updates, and **Bulk CSV Import**.
- **Billing / New Sale (POS):** Two-column interface supporting customer details (or walk-in), live inventory search, checkbox line-item addition, stock guardrails, server-side calculation, idempotent bill creation, atomic stock deduction, and optional bill print/download.
- **Sales History:** Filterable table of completed bills by bill number, customer name, contact, or date.
- **Analytics (Daily / Weekly / Monthly):** Dedicated tabs with calendar/month selectors showing total revenue, bill count, units sold, brand rankings, medicine performance, and remaining stock.
- **Business Location Isolation:** Pharmacy business coordinates are configured in Pharmacy Profile/Settings and never overwritten by the owner's device GPS.

---

## 7. Admin Module

Full-width top-navigation Admin Dashboard providing:

- **Overview:** Clickable live database KPI cards routing directly to filtered management views.
- **Users & Pharmacy Owners:** Paginated management, search, and account activation/deactivation with role isolation.
- **Pharmacy Verification Workflow:** Dedicated `Verifications` (`PENDING`), `Approved Pharmacies` (`APPROVED`), and `Rejected Applications` (`REJECTED`) views with document inspection, confirmation dialogs, rejection reasons, and audit recording.
- **Medicine Catalogue Management:** CRUD operations for verified generic formulations, active ingredients, strengths, dosage forms, and brands with duplicate prevention.
- **Audit Logs & Platform Monitoring:** Complete trail of administrative actions, backend health checks, and OCR error monitoring.

---

## 8. AI-Powered Prescription OCR and Medicine Matching

Located in `backend/app/ai/` and orchestrated via `backend/app/services/prescription_pipeline.py`:

- **OCR Integration (`ocr_service.py`):** Configurable document intelligence interface supporting external Document Intelligence credentials (`DOCUMENT_INTELLIGENCE_ENDPOINT`, `DOCUMENT_INTELLIGENCE_API_KEY`) as well as an explicitly labelled `mock_demo` mode for local/offline development.
- **Medicine Extraction (`extraction_service.py`):** Parses medication lines with strict Pydantic schemas while rejecting non-medicine PII (patient name, doctor name, hospital details, dates, signatures, phone numbers).
- **Normalisation & Formulation Matching (`normalisation_service.py`, `matching_engine.py`):** Normalises ingredient names, builds canonical `formulation_signature` keys (`ingredient + strength + dosage_form + route + release_mechanism`), and prevents unsafe higher-strength or unverified brand substitutions.
- **Safety & Uncertainty Handling (`safety_uncertainty.py`):** Assigns confidence scores against `OCR_CONFIDENCE_THRESHOLD`; low-confidence or unreadable entries are flagged as `Needs verification` and never guessed.
- **Availability Search (`availability_search.py`):** Queries actual pharmacy inventory within the patient's selected coordinates and search radius.

---

## 9. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Web Frontend** | Next.js 15 (`^15.1.6`), React 19, TypeScript, Tailwind CSS 4, Lucide Icons, Vitest, React Testing Library |
| **Mobile App** | React Native (`0.76.6`), Expo (`~52.0.23`), Expo Router, TypeScript, Expo Image Picker & Document Picker |
| **Backend API** | Python, FastAPI, Uvicorn, Pydantic v2, Pydantic Settings, SQLAlchemy, Alembic |
| **AI / Document Processing** | Document Intelligence OCR integration layer, Pillow (`pillow`), `pypdf`, deterministic formulation normalisation |
| **Database & Geospatial** | SQLite (seamless local development) / PostgreSQL + PostGIS (`geoalchemy2`, `postgis/postgis:16-3.4` in Docker/production) |
| **Caching & Async Jobs** | Redis 7, Celery |
| **Security & Auth** | PyJWT (access & refresh tokens), Cryptography / salted password hashing, Signed file access URLs, Rate limiting middleware |
| **Testing & Containers** | `pytest`, `pytest-asyncio`, `httpx`, `vitest`, Docker & Docker Compose |

---

## 10. System Architecture

```text
+-------------------------------------------------------------------------+
|                           Client Applications                           |
|   Next.js Web App (web/)               Expo Mobile App (mobile/)        |
|   - Patient Portal                     - Patient Mobile Flows           |
|   - Pharmacy Owner POS & Inventory     - Camera & File Prescription     |
|   - Admin Governance Dashboard                                          |
+------------------------------------+------------------------------------+
                                     | REST API (HTTPS / JSON / Multipart)
                                     v
+-------------------------------------------------------------------------+
|                        FastAPI Backend (backend/)                       |
|  - JWT Auth & Strict 3-Role RBAC (PATIENT | PHARMACY_OWNER | ADMIN)     |
|  - RateLimitMiddleware & CORS                                           |
|  - Routers: auth, patients, prescriptions, discovery, pharmacy, sales,  |
|             location, admin, files, notifications                       |
+-------------------+-------------------------+---------------------------+
                    |                         |
        +-----------v-----------+   +---------v--------------------------+
        |  AI & Domain Services |   |  Async & Caching Layer             |
        |  - OCR & Extraction   |   |  - Redis (cache & broker)          |
        |  - Formulation Match  |   |  - Celery Worker (OCR/tasks)       |
        |  - Atomic POS Billing |   +------------------------------------+
        |  - Sales Analytics    |
        +-----------+-----------+
                    |
        +-----------v-----------+   +------------------------------------+
        | Relational Database   |   | Private Object Vault               |
        | - SQLite (local dev)  |   | - storage_vault/ (gitignored)      |
        | - PostgreSQL+PostGIS  |   | - Prescriptions & Licences via     |
        |   (Docker / Prod)     |   |   signed/authenticated file tokens |
        +-----------------------+---+------------------------------------+
```

---

## 11. Project Folder Structure

```text
pharmIQ/
├── .env.example                      # Environment variable template (placeholders only)
├── .gitignore                        # Git exclusions (secrets, DBs, builds, storage_vault)
├── docker-compose.yml                # Multi-container stack (PostGIS, Redis, API, Celery, Web)
├── README.md                         # Project documentation
│
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt              # Python dependencies
│   ├── alembic.ini                   # Alembic migration configuration
│   ├── alembic/                      # Database schema migrations
│   │   ├── env.py
│   │   └── versions/
│   ├── app/
│   │   ├── main.py                   # FastAPI entrypoint & Swagger (/docs) setup
│   │   ├── bootstrap.py              # Reference medicine catalogue bootstrap
│   │   ├── seed.py                   # Seed helpers
│   │   ├── worker.py                 # Celery background task worker
│   │   ├── ai/                       # OCR, extraction, normalisation, matching & safety
│   │   ├── api/routers/              # REST endpoints (auth, patient, pharmacy, sales, admin, etc.)
│   │   ├── core/                     # Config, RBAC deps, JWT security, rate limit, private storage
│   │   ├── db/                       # SQLAlchemy engine & session management
│   │   ├── models/                   # SQLAlchemy ORM models & enums
│   │   ├── schemas/                  # Pydantic request/response schemas
│   │   └── services/                 # Billing, analytics, inventory, location, OCR pipeline, audit
│   └── tests/                        # Pytest backend integration & RBAC test suite
│
├── web/
│   ├── Dockerfile
│   ├── package.json                  # Next.js, React, Tailwind & Vitest scripts
│   ├── next.config.ts
│   ├── vitest.config.ts
│   └── src/
│       ├── app/                      # App Router pages (/login, /register, /patient/*, /pharmacy/*, /admin/*)
│       ├── components/               # Reusable UI, Navbar, MapLocationPickerModal, RouteModal
│       ├── context/                  # AuthContext & ToastContext
│       ├── lib/                      # Typed API client & helpers
│       └── __tests__/                # Vitest & React Testing Library component/flow tests
│
└── mobile/
    ├── app.json                      # Expo configuration
    ├── package.json                  # React Native / Expo dependencies
    ├── tsconfig.json
    ├── app/                          # Expo Router tabs (index, search, scan, profile, auth)
    └── src/                          # Mobile AuthContext, API client, theme tokens, BrandMark
```

---

## 12. Installation Instructions

### Prerequisites

- **Python** 3.11+
- **Node.js** 20+ and **npm**
- **Docker Desktop / Docker Compose** (optional, for PostgreSQL + PostGIS & Redis containerized stack)
- **Expo Go / Android Studio / Xcode** (optional, for running the React Native mobile client)

### Clone Repository

```bash
git clone https://github.com/Sanjaybandaru01/PharmIQ.git
cd PharmIQ
```

---

## 13. Environment Variable Configuration

Copy `.env.example` to `.env` (in the project root and/or `backend/.env` for local backend execution) and replace placeholder values with your environment configuration:

```bash
cp .env.example .env
```

Key environment variables:

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `APP_NAME` | Application name | `PHARMIQ` |
| `ENVIRONMENT` | Runtime environment (`development` / `production`) | `development` |
| `JWT_SECRET_KEY` | Secret key for signing JWT access tokens | `change-in-production` |
| `JWT_REFRESH_SECRET_KEY` | Secret key for signing refresh tokens | `change-in-production` |
| `FILE_SIGNING_SECRET` | Secret for signed private file URLs | `change-in-production` |
| `DATABASE_URL` | SQLAlchemy DB URI (SQLite default in `config.py`, PostGIS in Docker) | `sqlite:///./pharmiq_local.db` or PostgreSQL URI |
| `USE_POSTGIS` | Enable PostGIS spatial queries | `false` (local) / `true` (Docker) |
| `REDIS_URL` | Redis connection string | `redis://localhost:6379/0` |
| `CELERY_TASK_ALWAYS_EAGER` | Execute tasks synchronously in local dev without separate broker | `true` |
| `OCR_PROVIDER` | OCR backend mode (`mock_demo` or external provider) | `mock_demo` |
| `DOCUMENT_INTELLIGENCE_ENDPOINT` | Optional external Document Intelligence URL | *(empty in demo mode)* |
| `DOCUMENT_INTELLIGENCE_API_KEY` | Optional external Document Intelligence API key | *(empty in demo mode)* |
| `NEXT_PUBLIC_API_URL` | Base API URL consumed by Next.js frontend | `http://localhost:8000/api/v1` |
| `EXPO_PUBLIC_API_URL` | Base API URL consumed by Expo mobile app | `http://localhost:8000/api/v1` |

> **Security Note:** Never commit `.env` files, real API keys, local database files (`*.db`), or `storage_vault/` documents.

---

## 14. Backend Startup Instructions

From the `backend/` directory:

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

- **Windows (PowerShell):** `.\.venv\Scripts\Activate.ps1`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies and run database migrations + FastAPI server:

```bash
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Interactive API documentation is available once running:

- **Swagger UI:** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`

---

## 15. Frontend Startup Instructions

### Web Application (`web/`)

```bash
cd web
npm install
npm run dev
```

For a production build and server:

```bash
npm run build
npm run start
```

The web dashboard runs at `http://localhost:3000`.

### Mobile Application (`mobile/`)

```bash
cd mobile
npm install
npm run start
```

Use `npm run android`, `npm run ios`, or scan the Expo Go QR code.

---

## 16. Database and Docker Setup

To run the complete stack with **PostgreSQL + PostGIS**, **Redis**, **FastAPI**, **Celery Worker**, and **Next.js** via Docker Compose from the repository root:

```bash
docker compose up --build
```

Services started by `docker-compose.yml`:

- `postgres` (`postgis/postgis:16-3.4`) on port `5432`
- `redis` (`redis:7-alpine`) on port `6379`
- `backend` (FastAPI + Uvicorn) on port `8000`
- `celery_worker` (`celery -A app.worker.celery_app worker`)
- `web` (Next.js) on port `3000`

Stop containers cleanly with:

```bash
docker compose down
```

---

## 17. Testing Instructions

### Backend Tests (`pytest`)

```bash
cd backend
pytest -v
```

Covers authentication & strict 3-role RBAC, OCR pipeline & AI matching safety checks, bulk CSV inventory import, atomic POS billing & stock movements, period sales analytics (daily/weekly/monthly), role-isolated geolocation, and complete admin approval/rejection workflows.

### Web Frontend Tests (`Vitest` & Next.js Build)

```bash
cd web
npm test
npm run build
```

Covers patient prescription camera/file upload & verification UI, interactive map location selection, pharmacy billing & analytics tabs, CSV import handling, pharmacy approval status synchronization, and admin dashboard workflows.

### Mobile Typecheck

```bash
cd mobile
npm run typecheck
```

---

## 18. Future Scope

- Direct POS & barcode/QR scanner hardware integration for pharmacy billing desks.
- Real-time HL7/FHIR e-prescription interoperability and digital pharmacist signature workflows.
- Multi-language OCR and patient instruction localization for regional accessibility.
- Automated batch-expiry alerts and supplier purchase-order replenishment forecasting.
- Push notifications (FCM/APNs) for verified stock alerts and licence renewal reminders.

---

## 19. Team Members and Mentor

**Department of Computational Intelligence**  
**B.Tech – Artificial Intelligence and Machine Learning**

### Project Team

| Name | Roll Number |
| :--- | :--- |
| **Bandaru Sanjay** | `24N31A6624` |
| **Birudu Rajkumar** | `24N31A6634` |
| **Bejawada Sri Charan Tej** | `24N31A6628` |

### Project Mentor

- **Mr. M. Vinay**
