import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { EmailTemplateRenderer } from './email-template.renderer';

const names = fs
  .readdirSync(path.join(__dirname, '..', 'templates'))
  .filter((file) => file.endsWith('.hbs') && file !== 'layout.hbs')
  .map((file) => file.replace('.hbs', ''));

describe('EmailTemplateRenderer', () => {
  const original = process.env.BRAND_NAME;
  const renderer = new EmailTemplateRenderer(names, new Logger());

  afterEach(() => {
    if (original === undefined) delete process.env.BRAND_NAME;
    else process.env.BRAND_NAME = original;
  });

  it.each(names)('%s shows the default brand name', (name) => {
    delete process.env.BRAND_NAME;
    const html = renderer.render(name, {});
    expect(html).toContain('Seedwell Clinic');
    expect(html).not.toMatch(/smart ?clinic/i);
  });

  it.each(names)('%s follows BRAND_NAME', (name) => {
    process.env.BRAND_NAME = 'Other Brand';
    const html = renderer.render(name, {});
    expect(html).toContain('Other Brand');
    expect(html).not.toContain('Seedwell');
  });
});
