// S32 R4, D-S32-2: the extension's public key, which pins its id, and the id Chrome derives from it. Only the public half exists; an unpacked load needs no private key.

/** The base64 RSA-2048 public key (SPKI DER) the manifest's `key` carries. */
export const EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAiJmMkekgbklx7k0XItBH4HLYMZ7qnw6/rSwHvVWsMUD2u2PBUK9JLRcicptmvyFwYCSHMDmynVS4oR5SEXTflVrbPGphnymRu92ETUEDeKsVEMfzv6bgQfLAmaurA/z7tU3R2RV4+BSUEltWIt20Vu5gJBJ+BF358xCf4VLDy5vxLYXS/rii6/RplyeWJ9g0erkF8yJx5wwMqGun5KrlHneHqUuDZxEOL0oYNB8Hlr384WWiDR2h788wDJuWLG311PDbL8uOLW4udcCOWhEAsQ7oMkxtpao2CkcLOXW2jlOv0L40prQulAg5xy2eOLGo9VdQB03YxnVqVNVFp64CCQIDAQAB';

/** The id Chrome derives from EXTENSION_KEY: the first 16 bytes of its SHA-256, each hex digit 0-f written a-p. */
export const EXTENSION_ID = 'hgkcjdepoadbjdcnffklgnpglbljhndd';
