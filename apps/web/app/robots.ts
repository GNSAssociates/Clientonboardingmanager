import type { MetadataRoute } from "next";

// Staff tools and private client links: nothing here belongs in a search engine.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
