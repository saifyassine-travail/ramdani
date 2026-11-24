<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\BackupController;

// Google OAuth routes for Drive linking
Route::get('/auth/google', [BackupController::class, 'redirectToGoogle'])->name('auth.google');
Route::get('/auth/google/callback', [BackupController::class, 'handleGoogleCallback'])->name('auth.google.callback');