import NextAuth from "next-auth"
import authConfig from "./auth.config"

const { auth } = NextAuth(authConfig)

export default auth

export const config = {
  // El manifest y los íconos van sin sesión: el navegador pide el manifest sin cookies
  matcher: ["/((?!api/auth|api/cron|_next/static|_next/image|favicon.ico|(?:site\\.webmanifest|favicon\\.svg|apple-touch-icon\\.png|icon-192\\.png|icon-512\\.png)$).*)"],
}
