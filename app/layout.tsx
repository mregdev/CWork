import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import './campus.css';
import './minimal.css';
import { AppearanceProvider } from '@/components/appearance';
const appearanceBoot = `try{const p=JSON.parse(localStorage.getItem('53-appearance')||'{}');document.documentElement.classList.toggle('dark',p.theme==='dark'||(p.theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches));document.documentElement.dataset.background=['grid','soft'].includes(p.background)?p.background:'plain'}catch{}`;

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: '53 CWork Local Intra · İlerleme Haritası',
  description:
    'C havuzu ve ana eğitim projeleri için kullanıcıya özel yerel ilerleme haritası.',
  icons: {
    icon: [{ url: '/favicon.svg?v=2', type: 'image/svg+xml' }],
    apple: '/53.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: appearanceBoot }} /></head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <AppearanceProvider>{children}</AppearanceProvider>
      </body>
    </html>
  );
}
