import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { DEFAULT_LOCALE, Locale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import { getBrandName } from 'src/config/brand.config';
import { buildFrontendUrl } from 'src/config/frontend.config';
import { EmailTemplateRenderer } from './utils/email-template.renderer';

type MailProvider = 'nodemailer' | 'resend' | 'console';

const TEMPLATE_NAMES = [
  'verification',
  'password-reset',
  'welcome',
  'welcome-temp-password',
];

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private provider: MailProvider = 'console';
  private transporter?: Transporter;
  private resend?: Resend;
  private readonly templates = new EmailTemplateRenderer(
    TEMPLATE_NAMES,
    this.logger,
  );

  constructor(private configService: ConfigService) {
    this.initializeMailer();
  }

  /**
   * Initialize email provider based on runtime environment.
   */
  private initializeMailer() {
    const nodeEnv =
      this.configService.get<string>('NODE_ENV') || process.env.NODE_ENV;

    if (nodeEnv === 'production') {
      this.initializeResend();
      return;
    }

    this.initializeNodemailer();
  }

  /**
   * Initialize Resend for production.
   */
  private initializeResend() {
    const resendApiKey = this.configService.get<string>('RESEND_API_KEY');

    if (!resendApiKey) {
      this.logger.warn(
        'RESEND_API_KEY not found. Production emails will be logged to console only.',
      );
      this.provider = 'console';
      return;
    }

    this.resend = new Resend(resendApiKey);
    this.provider = 'resend';
    this.logger.log('Resend email provider is ready to send emails');
  }

  /**
   * Initialize Nodemailer for non-production environments.
   */
  private initializeNodemailer() {
    const mailHost = this.configService.get<string>('MAIL_HOST');
    const mailPort = this.configService.get<number>('MAIL_PORT');
    const mailUser = this.configService.get<string>('MAIL_USER');
    const mailPassword = this.configService.get<string>('MAIL_PASSWORD');

    // If email config is not set, use console logging only
    if (!mailHost || !mailUser || !mailPassword) {
      this.logger.warn(
        'Nodemailer configuration not found. Emails will be logged to console only.',
      );
      this.provider = 'console';
      return;
    }

    this.transporter = createTransport({
      host: mailHost,
      port: Number(mailPort),
      secure: Number(mailPort) === 465, // true for 465, false for other ports (like 587)
      auth: {
        user: mailUser,
        pass: mailPassword,
      },
      tls: {
        rejectUnauthorized: false, // Prevents certificate chain validation failures in local/dev environments
      },
    });
    this.provider = 'nodemailer';

    // Verify transporter configuration
    this.transporter.verify((error) => {
      if (error) {
        this.logger.error('Email transporter verification failed:', error);
      } else {
        this.logger.log('Email transporter is ready to send emails');
      }
    });
  }

  /** Sends the code that confirms a new account. */
  async sendVerificationEmail(
    email: string,
    fullName: string,
    code: string,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<void> {
    await this.sendTemplate('verification', 'verification', locale, {
      to: email,
      name: fullName,
      code,
    });
  }

  /** Sends the code that allows a new password. */
  async sendPasswordResetEmail(
    email: string,
    fullName: string,
    code: string,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<void> {
    await this.sendTemplate('password-reset', 'passwordReset', locale, {
      to: email,
      name: fullName,
      code,
    });
  }

  /** Welcomes somebody who confirmed their account. */
  async sendWelcomeEmail(
    email: string,
    fullName: string,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<void> {
    await this.sendTemplate('welcome', 'welcome', locale, {
      to: email,
      name: fullName,
      loginUrl: this.buildUrl(`/${locale}/login`),
    });
  }

  /** Tells a patient the password of the account the clinic made for them. */
  async sendTemporaryPasswordEmail(
    email: string,
    fullName: string,
    tempPassword: string,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<void> {
    await this.sendTemplate('welcome-temp-password', 'tempPassword', locale, {
      to: email,
      name: fullName,
      email,
      tempPassword,
      loginUrl: this.buildUrl(`/${locale}/login`),
    });
  }

  private async sendTemplate(
    template: string,
    texts: 'verification' | 'passwordReset' | 'welcome' | 'tempPassword',
    locale: Locale,
    data: {
      to: string;
      name: string;
      code?: string;
      email?: string;
      tempPassword?: string;
      loginUrl?: string;
    },
  ): Promise<void> {
    const subject = translate(locale, `emails.${texts}.subject`, {
      brandName: getBrandName(),
    });
    const html = this.templates.render(
      template,
      {
        ...data,
        subject,
        subheader: translate(locale, `emails.${texts}.heading`),
      },
      locale,
    );
    const { to, name, code, tempPassword } = data;
    await this.sendMail(to, subject, html, name, code ?? tempPassword);
  }

  /**
   * Public method to send email (for NotificationsService)
   */
  async sendMail(
    to: string,
    subject: string,
    html: string,
    fullName?: string,
    code?: string,
  ): Promise<void> {
    try {
      if (this.provider === 'resend' && this.resend) {
        await this.sendWithResend(to, subject, html);
        return;
      }

      if (this.provider === 'nodemailer' && this.transporter) {
        await this.sendWithNodemailer(to, subject, html);
        return;
      }

      this.logEmailToConsole(to, subject, fullName, code, 'Console Mode');
    } catch (error) {
      this.logger.error('Failed to send email:', error);
      // Fallback to console logging
      this.logEmailToConsole(to, subject, fullName, code, 'Fallback Mode');
    }
  }

  private async sendWithResend(
    to: string,
    subject: string,
    html: string,
  ): Promise<void> {
    const mailFrom = this.getMailFrom();

    if (!mailFrom) {
      throw new Error('RESEND_FROM or MAIL_FROM must be configured');
    }

    const { error } = await this.resend!.emails.send({
      from: mailFrom,
      to,
      subject,
      html,
    });

    if (error) {
      throw new Error(error.message || 'Failed to send email via Resend');
    }

    this.logger.log(`Email sent successfully to ${to} via Resend`);
  }

  private async sendWithNodemailer(
    to: string,
    subject: string,
    html: string,
  ): Promise<void> {
    const mailFrom = this.getMailFrom();

    if (!mailFrom) {
      throw new Error('MAIL_FROM must be configured');
    }

    await this.transporter!.sendMail({
      from: mailFrom,
      to,
      subject,
      html,
    });

    this.logger.log(`Email sent successfully to ${to} via Nodemailer`);
  }

  private getMailFrom(): string | undefined {
    return (
      this.configService.get<string>('RESEND_FROM') ||
      this.configService.get<string>('MAIL_FROM')
    );
  }

  private logEmailToConsole(
    to: string,
    subject: string,
    fullName?: string,
    code?: string,
    mode = 'Console Mode',
  ): void {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const safeCode = code ? (isProduction ? '[REDACTED]' : code) : undefined;

    this.logger.log(`
      ═══════════════════════════════════════
      EMAIL (${mode})
      ═══════════════════════════════════════
      To: ${to}
      Subject: ${subject}
      ${fullName ? `Name: ${fullName}` : ''}
      ${safeCode ? `OTP/Temp Credential: ${safeCode}` : ''}
      ═══════════════════════════════════════
    `);
  }

  private buildUrl(path: string): string {
    return buildFrontendUrl(
      path,
      this.configService.get<string>('FRONTEND_URL'),
    );
  }
}
