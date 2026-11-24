<?php

namespace App\Exceptions\PatientSummary;

use RuntimeException;

/**
 * Thrown when Django responded with a successful HTTP status but the
 * response body doesn't match the expected envelope (not valid JSON,
 * or missing the "summary"/"meta" keys) — distinct from a network or
 * HTTP-level failure (SummaryServiceUnavailableException).
 */
class InvalidSummaryResponseException extends RuntimeException
{
    //
}
