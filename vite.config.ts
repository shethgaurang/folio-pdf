import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// Relative base ('./') allows the built dist/ bundle to run cleanly from
// root domains (Vercel, Netlify, Cloudflare Pages) and subpaths (GitHub Pages).
export default defineConfig({
  base: './',
  plugins: [react()],
})
