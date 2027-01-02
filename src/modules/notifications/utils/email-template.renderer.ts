import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as Handlebars from 'handlebars';
import * as path from 'path';
import { DEFAULT_LOCALE, Locale } from 'src/common/i18n/locale';
import {
  MessageKey,
  MessageParams,
  translate,
} from 'src/common/i18n/translate';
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

  render(
    name: string,
    data: Record<string, unknown>,
    locale: Locale = DEFAULT_LOCALE,
  ): string {
    const template = this.templates[name];
    if (!template || !this.layoutTemplate) {
      this.logger.error(`Template ${name} or layout not found`);
      return '';
    }
    const context = {
      brandName: getBrandName(),
      year: new Date().getFullYear(),
      locale,
      ...data,
    };
    const t = (key: string) =>
      translate(
        locale,
        `emails.${key}` as MessageKey,
        context as MessageParams,
      );
    const options: Handlebars.RuntimeOptions = {
      helpers: {
        /** A sentence of common/i18n/messages, with the values of this email. */
        t: (key: string) => t(key),
        /** One line with a label and a value. Nothing when there is no value. */
        field: (key: keyof typeof context) => {
          const value = context[key];
          if (value === undefined || value === null || value === '') return '';
          return new Handlebars.SafeString(
            `<div class="detail-row"><span class="detail-label">${t(`fields.${key}`)}:</span> <span class="detail-value">${Handlebars.escapeExpression(String(value))}</span></div>`,
          );
        },
      },
    };
    return this.layoutTemplate(
      { ...context, body: template(context, options) },
      options,
    );
  }

  private load(name: string): Handlebars.TemplateDelegate | undefined {
    const file = path.join(TEMPLATES_DIR, `${name}.hbs`);
    return fs.existsSync(file)
      ? Handlebars.compile(fs.readFileSync(file, 'utf-8'))
      : undefined;
  }
}
