import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/pages/api/auth/[...nextauth]";
import { getDb } from "@/lib/db";
import {
  controlManualLogin,
  getManualLoginScreenshot,
} from "@/lib/linkedin/session";

function sameOrigin(req: NextApiRequest): boolean {
  const origin = req.headers.origin;
  if (!origin) return req.headers["sec-fetch-site"] === "same-origin";
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = req.headers["x-forwarded-host"];
    const requestHost = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost || req.headers.host;
    const configuredHost = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL).host : requestHost;
    return originHost === requestHost || originHost === configuredHost;
  } catch {
    return false;
  }
}

export const config = {
  api: { bodyParser: { sizeLimit: "4kb" } },
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).end();

  const session = await getServerSession(req, res, authOptions);
  if (!session) return res.status(401).json({ error: "Not authenticated" });
  if (!sameOrigin(req)) return res.status(403).json({ error: "Invalid origin" });

  const id = req.query.id as string;
  const db = getDb();
  const account = db.prepare("SELECT id FROM accounts WHERE id = ?").get(id);
  if (!account) return res.status(404).json({ error: "Account not found" });

  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Vary", "Cookie, Origin");

  try {
    if (req.method === "GET") {
      const view = await getManualLoginScreenshot(id);
      if (view.status === "expired") return res.status(410).json(view);
      return res.status(200).json(view);
    }

    const result = await controlManualLogin(id, req.body as {
      kind?: string;
      x?: number;
      y?: number;
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
      text?: string;
      key?: string;
      deltaY?: number;
    });
    if (result.status === "expired") return res.status(410).json(result);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(400).json({ error: (error as Error).message });
  }
}
