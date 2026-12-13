"use client";
import { ThemeProvider as Provider } from "next-themes";
export function ThemeProvider({
  children,
  nonce,
}: {
  children: React.ReactNode;
  nonce?: string;
}) {
  return (
    <Provider attribute="class" defaultTheme="dark" enableSystem nonce={nonce}>
      {children}
    </Provider>
  );
}
