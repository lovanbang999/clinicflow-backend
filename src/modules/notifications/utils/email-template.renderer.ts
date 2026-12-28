import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as Handlebars from 'handlebars';
import * as path from 'path';
import { getBrandName } from 'src/config/brand.config';

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');

/** Compiles the email templates once and renders them inside the shared layout. */
export class EmailTemplateRenderer {
  private layoutTemplate?: Handlebars.TemplateDelegate;
  private readonly templates: Record<string, Handlebars.TemplateDelegate> = {};

  constructor(
    templateNames: readonly string[],
    private readonly logger: Logger,
  ) {
    try {
      this.layoutTemplate = this.load('layout');
      for (const name of templateNames) {
        const template = this.load(name);
        if (template) this.templates[name] = template;
      }
    } catch (error) {
      this.logger.error('Failed to load email templates:', error);
    }
  }

  render(name: string, data: Record<string, unknown>): string {
    const template = this.templates[name];
    if (!template || !this.layoutTemplate) {
      this.logger.error(`Template ${name} or layout not found`);
      return '';
    }
    const context = { brandName: getBrandName(), ...data };
    return this.layoutTemplate({ ...context, body: template(context) });
  }

  private load(name: string): Handlebars.TemplateDelegate | undefined {
    const file = path.join(TEMPLATES_DIR, `${name}.hbs`);
    return fs.existsSync(file)
      ? Handlebars.compile(fs.readFileSync(file, 'utf-8'))
      : undefined;
  }
}
