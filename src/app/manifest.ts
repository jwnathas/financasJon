import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FinOps Pessoal",
    short_name: "FinOps",
    description:
      "Controle financeiro pessoal 2026–2028 em regime de caixa, arquitetura de dois relógios, auditoria OCR e Viagem Europa 2027.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0A0F1A",
    theme_color: "#0A0F1A",
    lang: "pt-BR",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
