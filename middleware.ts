// Compose the national calculator only. All guides, images and JSON stay on their own routes.
export const config = { matcher: ['/national-tools/white-christmas', '/national-tools/white-christmas/'] };

export default function middleware(request: Request) {
  const url = new URL(request.url);
  if (url.pathname !== '/national-tools/white-christmas/' &&
      url.pathname !== '/national-tools/white-christmas') return;
  url.pathname = '/api/christmas-page';
  url.search = '';
  return new Response(null, { headers: { 'x-middleware-rewrite': url.href } });
}
