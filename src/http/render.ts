import path from 'node:path';
import ejs from 'ejs';

const viewsDir = process.env.VIEWS_DIR
  ? path.resolve(process.env.VIEWS_DIR)
  : path.join(process.cwd(), 'views');

export async function renderPage(
  view: string,
  data: Record<string, unknown>,
): Promise<string> {
  return ejs.renderFile(path.join(viewsDir, `${view}.ejs`), data, {
    async: true,
    rmWhitespace: false,
  });
}
