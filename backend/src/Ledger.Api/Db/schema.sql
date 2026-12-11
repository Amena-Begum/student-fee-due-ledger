CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  code int NOT NULL UNIQUE,            -- 3-digit receipt prefix (100..999)
  receipt_seq bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_branches_name ON branches (lower(name));

CREATE TABLE IF NOT EXISTS programs (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS courses (
  id uuid PRIMARY KEY,
  program_id uuid NOT NULL REFERENCES programs(id),
  name text NOT NULL,
  fee bigint NOT NULL CHECK (fee >= 0),
  position int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  mobile text NOT NULL,
  mobile_digits text NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  program_id uuid NOT NULL REFERENCES programs(id),
  discount_percent numeric(5,2) NOT NULL CHECK (discount_percent BETWEEN 0 AND 100),
  total_fee bigint NOT NULL,
  total_discount bigint NOT NULL,
  total_payable bigint NOT NULL,
  enrolled_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_students_branch ON students (branch_id);

-- fee/discount snapshot taken at admission; later course fee changes never touch it
CREATE TABLE IF NOT EXISTS enrollment_courses (
  student_id uuid NOT NULL REFERENCES students(id),
  course_id uuid NOT NULL REFERENCES courses(id),
  position int NOT NULL,
  fee bigint NOT NULL,
  discount bigint NOT NULL,
  payable bigint NOT NULL,
  PRIMARY KEY (student_id, course_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES students(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  receipt_no char(10) NOT NULL UNIQUE,
  amount bigint NOT NULL CHECK (amount > 0),
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_idem ON payments (student_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payments_student ON payments (student_id);
CREATE INDEX IF NOT EXISTS ix_payments_branch_received ON payments (branch_id, received_at);

CREATE TABLE IF NOT EXISTS reversals (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
  reason text NOT NULL,
  reversed_at timestamptz NOT NULL DEFAULT now(),
  branch_id uuid NOT NULL REFERENCES branches(id)   -- branch of the ORIGINAL payment
);
CREATE INDEX IF NOT EXISTS ix_reversals_branch_at ON reversals (branch_id, reversed_at);
