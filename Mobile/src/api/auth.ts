import { request } from "@/src/api/client";

export interface User {
  id: number;
  name: string;
  email: string;
  role?: string;
  permissions?: string | string[];
  created_at?: string;
  updated_at?: string;
}

interface LoginPayload {
  user: User;
  token: string;
  /**
   * Double authentification active (OWASP A07) : le mot de passe est bon
   * mais le backend n'a émis AUCUN token. `challenge` doit être renvoyé
   * avec le code via loginTwoFactor().
   */
  two_factor_required?: boolean;
  challenge?: string;
  recovery_codes_remaining?: number | null;
}

export async function login(email: string, password: string, deviceName: string) {
  return request<LoginPayload>("/login", {
    method: "POST",
    body: { email, password, device_name: deviceName },
  });
}

/** Deuxième étape : échange le défi + un code (TOTP ou secours) contre le token. */
export async function loginTwoFactor(challenge: string, code: string, deviceName: string) {
  return request<LoginPayload>("/login/two-factor", {
    method: "POST",
    body: { challenge, code, device_name: deviceName },
  });
}

export async function logout() {
  return request<{ message: string }>("/logout", { method: "POST" });
}

export async function getUser() {
  return request<User>("/user", { method: "GET" });
}
