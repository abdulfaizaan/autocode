const DEFAULT_SECTIONS = [
  { type: "hero", title: "Hero Section", body: "", cta: "Get Started" },
  { type: "about", title: "About Section", body: "" },
  { type: "services", title: "Services Section", body: "" },
  { type: "contact", title: "Contact Section", body: "" },
];

export function editorStateFromPage(page) {
  const sections = page?.sections?.length ? structuredClone(page.sections) : structuredClone(DEFAULT_SECTIONS);
  const hero = sections.find((section) => section.type === "hero");
  return {
    title: page?.title || "Build Something Amazing",
    subtitle: hero?.body || "Create beautiful websites with the power of AI.",
    buttonText: hero?.cta || "Get Started",
    themeColor: page?.themeColor || "#7658ed",
    sections,
  };
}

export function savedPageFromPage(page, edits) {
  const sections = edits.sections.map((section) => ({ ...section }));
  const hero = sections.find((section) => section.type === "hero");
  if (hero) {
    hero.title = edits.title;
    hero.body = edits.subtitle;
    hero.cta = edits.buttonText;
  } else {
    sections.unshift({ type: "hero", title: edits.title, body: edits.subtitle, cta: edits.buttonText });
  }
  return {
    ...(page || {}),
    title: edits.title,
    sections,
    themeColor: edits.themeColor,
    seo: page?.seo || {
      title: `${edits.title} | Autosite`,
      description: edits.subtitle,
      keywords: edits.title,
      altTextMissing: false,
    },
  };
}
