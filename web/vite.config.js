import { defineConfig } from 'vite';

// Relative base, so the same build works at a domain root, under the GitHub
// Pages project path (/EMG-Robotic-Hand/), or opened from any folder.
export default defineConfig({
  base: './',
});
