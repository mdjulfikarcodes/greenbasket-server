import dotenv from "dotenv";

dotenv.config({ quiet: true });

function readRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function readOptionalEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function readHttpUrl(name: string, value: string): string {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid http(s) URL.`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${name} must use the http or https protocol.`);
  }

  return value.replace(/\/+$/, "");
}

function readPort(betterAuthUrl: string): number {
  const rawPort = readOptionalEnv("PORT");

  if (rawPort !== undefined) {
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("PORT must be an integer between 1 and 65535.");
    }
    return port;
  }

  const urlPort = new URL(betterAuthUrl).port;
  if (urlPort) {
    return Number(urlPort);
  }

  return 5000;
}

const betterAuthUrl = readHttpUrl(
  "BETTER_AUTH_URL",
  readRequiredEnv("BETTER_AUTH_URL"),
);
const clientUrl = readHttpUrl("CLIENT_URL", readRequiredEnv("CLIENT_URL"));
const mongodbUri = readRequiredEnv("MONGODB_URI");
const betterAuthSecret = readRequiredEnv("BETTER_AUTH_SECRET");

if (!/^mongodb(\+srv)?:\/\//.test(mongodbUri)) {
  throw new Error("MONGODB_URI must start with mongodb:// or mongodb+srv://.");
}

if (betterAuthSecret.length < 32) {
  throw new Error("BETTER_AUTH_SECRET must be at least 32 characters long.");
}

const nodeEnv = readOptionalEnv("NODE_ENV") ?? "development";

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === "production",
  port: readPort(betterAuthUrl),
  mongodbUri,
  betterAuthSecret,
  betterAuthUrl,
  clientUrl,
  googleClientId: readOptionalEnv("GOOGLE_CLIENT_ID"),
  googleClientSecret: readOptionalEnv("GOOGLE_CLIENT_SECRET"),
});
