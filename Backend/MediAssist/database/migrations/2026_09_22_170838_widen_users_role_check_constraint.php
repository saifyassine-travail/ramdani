<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The original migration created "role" as enum('admin','nurse'), but
     * SettingsController has always validated 4 roles (admin, doctor, nurse,
     * receptionist). Creating a doctor/receptionist account has been failing
     * with a DB check-constraint violation since day one; widen it to match
     * what the application actually accepts.
     */
    public function up(): void
    {
        // Postgres-only syntax — no-op on SQLite, which the test suite uses;
        // SQLite has no separate named CHECK constraint to rebuild here.
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
            DB::statement("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'doctor', 'nurse', 'receptionist'))");
        }
    }

    public function down(): void
    {
        if (DB::connection()->getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
            DB::statement("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'nurse'))");
        }
    }
};
