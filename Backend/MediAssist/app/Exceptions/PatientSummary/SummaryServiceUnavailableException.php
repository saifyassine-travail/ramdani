<?php

namespace App\Exceptions\PatientSummary;

use RuntimeException;
use Throwable;

/**
 * Thrown whenever the Django summary microservice could not be reached
 * or did not produce a usable result: connection failure, timeout,
 * persistent 5xx after retries, a 4xx rejection, or the circuit
 * breaker being open. Callers (the future PatientSummaryController)
 * should translate this into a generic 503 for the client — never
 * expose the underlying network/HTTP detail.
 */
class SummaryServiceUnavailableException extends RuntimeException
{
    public static function fromThrowable(string $message, Throwable $previous): self
    {
        return new self($message, previous: $previous);
    }

    public static function circuitOpen(): self
    {
        return new self(
            'Le service de résumé IA est temporairement indisponible (plusieurs échecs récents détectés).'
        );
    }
}
