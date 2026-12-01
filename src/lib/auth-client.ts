"use client";

import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { auth } from "./auth";

// inferAdditionalFields: o cadastro aceita o campo "telefone" (só tipo; nada do servidor vem para o cliente).
export const authClient = createAuthClient({ plugins: [inferAdditionalFields<typeof auth>()] });
