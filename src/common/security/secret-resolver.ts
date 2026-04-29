import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';

const DEFAULT_MIN_SECRET_LENGTH = 32;
const runtimeSecrets = new Map<string, string>();

function looksWeakSecret(secret: string) {
  const normalized = secret.trim().toLowerCase();

  if (!normalized) {
    return true;
  }

  if (
    normalized.includes('change-me') ||
    normalized.includes('changeme') ||
    normalized.includes('your-secret') ||
    normalized === 'secret'
  ) {
    return true;
  }

  return false;
}

type SecretOptions = {
  fallbackKeys?: string[];
  minLength?: number;
};

function getOrCreateRuntimeSecret(secretKey: string, minLength: number) {
  const existing = runtimeSecrets.get(secretKey);
  if (existing) {
    return existing;
  }

  const byteLength = Math.max(32, Math.ceil(minLength / 2));
  const generated = randomBytes(byteLength).toString('hex');
  runtimeSecrets.set(secretKey, generated);
  console.warn(
    `[security] Generated runtime secret for ${secretKey}. Set a strong value in environment variables to avoid token reset on restart.`,
  );

  return generated;
}

export function getRequiredSecret(config: ConfigService, key: string, options?: SecretOptions) {
  const fallbackKeys = options?.fallbackKeys ?? [];
  const minLength = options?.minLength ?? DEFAULT_MIN_SECRET_LENGTH;
  const candidateKeys = [key, ...fallbackKeys];
  const isProduction = config.get<string>('NODE_ENV') === 'production';

  for (const candidateKey of candidateKeys) {
    const value = config.get<string>(candidateKey)?.trim();

    if (!value) {
      continue;
    }

    if (value.length < minLength || looksWeakSecret(value)) {
      if (!isProduction) {
        return getOrCreateRuntimeSecret(candidateKey, minLength);
      }

      throw new Error(
        `${candidateKey} must be at least ${minLength} characters and not use placeholder values`,
      );
    }

    return value;
  }

  if (!isProduction) {
    return getOrCreateRuntimeSecret(key, minLength);
  }

  throw new Error(`${key} must be configured with a strong secret`);
}