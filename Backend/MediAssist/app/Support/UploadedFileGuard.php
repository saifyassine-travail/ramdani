<?php

namespace App\Support;

use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;

class UploadedFileGuard
{
    /**
     * Vérifie le CONTENU réel du fichier (magic bytes via finfo), pas
     * seulement son extension/MIME déclaré — OWASP: un fichier peut mentir
     * sur son type via son nom ou l'en-tête Content-Type envoyé par le
     * client, jamais sur les octets qu'il contient réellement.
     */
    public static function assertRealMimeIn(UploadedFile $file, array $allowedMimes): void
    {
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        $realMime = finfo_file($finfo, $file->getRealPath());
        finfo_close($finfo);

        if (!in_array($realMime, $allowedMimes, true)) {
            throw ValidationException::withMessages([
                'file' => ["Le contenu du fichier ne correspond pas à un type autorisé (détecté : {$realMime})."],
            ]);
        }
    }
}
