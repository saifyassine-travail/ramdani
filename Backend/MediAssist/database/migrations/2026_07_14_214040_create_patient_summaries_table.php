<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('patient_summaries', function (Blueprint $table) {
            $table->id();

            $table->unsignedBigInteger('ID_patient');
            $table->foreign('ID_patient')->references('ID_patient')->on('patients')->onDelete('cascade');

            // sha256 of the canonicalized anonymized payload sent to Django —
            // drives the cache: unchanged hash means the medical record hasn't
            // evolved since the last summary, so no LLM call is needed.
            $table->string('input_hash', 64);

            // pending | completed | failed — plain string, not a SQL enum, to
            // stay consistent with backup_logs.status in this project.
            $table->string('status')->default('pending');

            $table->json('summary_json')->nullable();
            $table->string('provider')->nullable();
            $table->string('model_name')->nullable();
            $table->unsignedInteger('tokens_prompt')->nullable();
            $table->unsignedInteger('tokens_completion')->nullable();
            $table->unsignedInteger('latency_ms')->nullable();
            $table->string('error_code')->nullable();
            $table->text('error_message')->nullable();

            $table->unsignedBigInteger('generated_by')->nullable();
            $table->foreign('generated_by')->references('id')->on('users')->onDelete('set null');

            $table->timestamp('requested_at')->useCurrent();
            $table->timestamp('completed_at')->nullable();

            $table->timestamps();

            $table->index(['ID_patient', 'input_hash', 'status']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('patient_summaries');
    }
};
