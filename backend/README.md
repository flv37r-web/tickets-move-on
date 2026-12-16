# Tickets-move-on — Sistema de Gestión de Tickets e Incidencias

Aplicación web full-stack para el registro, priorización, seguimiento mediante bitácora y control transaccional de estados de incidencias operativas.

## Stack Tecnológico
- **Frontend:** React, Vite, Tailwind CSS v4, Axios, Lucide React
- **Backend:** Node.js, Express, Zod, pg (node-postgres)
- **Base de Datos:** PostgreSQL (Supabase)

## Estructura del Repositorio
- `backend/` — API REST en Express, validación de esquemas y entorno con Zod, y pool de conexiones a PostgreSQL.
- `frontend/` — Interfaz SPA en React + Vite.
- `database/schema.sql` — Script SQL con tablas, secuencia de folios, triggers y datos semilla.

## Requisitos Previos
- Node.js v18 o superior
- Una base de datos PostgreSQL (o proyecto en Supabase) con el script `database/schema.sql` ejecutado.

## Instalación y Ejecución Local

### 1. Configurar y levantar el Backend
```bash
cd backend
npm install
cp .env.example .env