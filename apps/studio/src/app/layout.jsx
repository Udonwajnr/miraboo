import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fredoka";
import "@fontsource-variable/nunito";
import "@fontsource-variable/lora";
import "./globals.css";
import Providers from "./providers";

export const metadata = { title: "Miraboo Studio", description: "Create and Dream" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen"><Providers>{children}</Providers></body>
    </html>
  );
}
