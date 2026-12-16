-- 1. Catálogo de categorías
CREATE TABLE categories (
  id INT2 GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  default_priority VARCHAR(20) NOT NULL CHECK (default_priority IN ('BAJA', 'MEDIA', 'ALTA', 'CRITICA')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Matriz de transiciones de estado permitidas
CREATE TABLE ticket_status_transitions (
  from_status VARCHAR(30) NOT NULL,
  to_status VARCHAR(30) NOT NULL,
  requires_comment BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (from_status, to_status)
);

-- 3. Secuencia atómica para folios (TCK-0001, TCK-0002...)
CREATE SEQUENCE ticket_folio_seq START 1;

-- 4. Tabla principal de tickets
CREATE TABLE tickets (
  id INT8 GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  folio VARCHAR(20) UNIQUE NOT NULL,
  category_id INT2 NOT NULL REFERENCES categories(id),
  requester_name VARCHAR(120) NOT NULL,
  requester_contact VARCHAR(120),
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  priority VARCHAR(20) NOT NULL CHECK (priority IN ('BAJA', 'MEDIA', 'ALTA', 'CRITICA')),
  status VARCHAR(30) NOT NULL DEFAULT 'ABIERTO' CHECK (status IN ('ABIERTO', 'EN_PROGRESO', 'ESPERANDO_INFO', 'RESUELTO', 'CERRADO')),
  assigned_to VARCHAR(120),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Bitácora cronológica de eventos
CREATE TABLE ticket_events (
  id INT8 GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id INT8 NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL,
  previous_status VARCHAR(30),
  new_status VARCHAR(30),
  previous_priority VARCHAR(20),
  new_priority VARCHAR(20),
  actor_name VARCHAR(120) NOT NULL,
  actor_role VARCHAR(30) NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Trigger para actualizar updated_at automáticamente
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_tickets_updated_at
BEFORE UPDATE ON tickets
FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- 7. Datos semilla (Categorías y Transiciones)
INSERT INTO categories (slug, name, default_priority, is_active) VALUES
  ('redes', 'Redes e Internet', 'ALTA', TRUE),
  ('hardware', 'Equipos y Periféricos', 'MEDIA', TRUE),
  ('software', 'Sistemas y Accesos', 'MEDIA', TRUE),
  ('operacion', 'Operación / Instalaciones', 'BAJA', TRUE);

INSERT INTO ticket_status_transitions (from_status, to_status, requires_comment) VALUES
  ('ABIERTO', 'EN_PROGRESO', TRUE),
  ('ABIERTO', 'ESPERANDO_INFO', TRUE),
  ('ABIERTO', 'RESUELTO', TRUE),
  ('EN_PROGRESO', 'ESPERANDO_INFO', TRUE),
  ('EN_PROGRESO', 'RESUELTO', TRUE),
  ('ESPERANDO_INFO', 'EN_PROGRESO', TRUE),
  ('ESPERANDO_INFO', 'RESUELTO', TRUE),
  ('RESUELTO', 'CERRADO', TRUE),
  ('RESUELTO', 'EN_PROGRESO', TRUE);