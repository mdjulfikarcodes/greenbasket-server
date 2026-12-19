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

function readPort(): number {
  const rawPort = readOptionalEnv("PORT");

  if (rawPort !== undefined) {
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("PORT must be an integer between 1 and 65535.");
    }
    return port;
  }

  return 5000;
}

const clientUrl = readHttpUrl("CLIENT_URL", readRequiredEnv("CLIENT_URL"));
const authServerUrl = readHttpUrl(
  "AUTH_SERVER_URL",
  readOptionalEnv("AUTH_SERVER_URL") ?? clientUrl,
);
const mongodbUri = readRequiredEnv("MONGODB_URI");

if (!/^mongodb(\+srv)?:\/\//.test(mongodbUri)) {
  throw new Error("MONGODB_URI must start with mongodb:// or mongodb+srv://.");
}

export const env = Object.freeze({
  port: readPort(),
  mongodbUri,
  clientUrl,
  authServerUrl,
});
