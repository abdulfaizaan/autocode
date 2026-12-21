export function buildGeneratedSite(prompt, pageNames) {
  const name = prompt.length > 32 ? `${prompt.slice(0, 32)}...` : prompt;
  const now = Date.now();
  return {
    id: `site_${now}`,
    name,
    description: prompt,
    status: "draft",
    themeColor: "#7658ed",
    published: false,
    pages: (pageNames.length ? pageNames : ["home", "about", "contact"]).map((slug, index) => ({
      id: `page_${now}_${index}`,
      slug,
      title: slug === "home" ? name : slug.replace(/^./, (c) => c.toUpperCase()),
      sections: [
        { type: "hero", title: name, body: prompt, cta: "Get Started" },
        { type: "about", title: "About", body: `We help customers with ${prompt}.` },
        { type: "contact", title: "Contact", body: "Tell us how we can help." },
      ],
      seo: {
        title: `${name} | Autosite`,
        description: prompt,
        keywords: prompt.split(/\s+/).slice(0, 5).join(", "),
        altTextMissing: true,
      },
    })),
  };
}
