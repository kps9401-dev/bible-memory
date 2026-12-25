import { createTransport } from 'nodemailer';
import type { Mailer } from './account-auth';

/** Gmail로 메일을 보낸다. 비밀번호는 Google 계정의 "앱 비밀번호"(16자리) */
export function createGmailMailer(address: string, appPassword: string): Mailer {
  const transport = createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: address, pass: appPassword },
  });
  return {
    async sendResetCode(to, code, minutes) {
      await transport.sendMail({
        from: { name: 'MEMORA', address },
        to,
        subject: `[MEMORA] 비밀번호 재설정 인증번호 ${code}`,
        text: [
          'MEMORA 비밀번호 재설정 인증번호입니다.',
          '',
          `인증번호: ${code}`,
          '',
          `앱에 ${minutes}분 안에 입력해 주세요.`,
          '직접 요청하지 않았다면 이 메일을 무시하셔도 됩니다. 비밀번호는 바뀌지 않습니다.',
          '이 번호를 다른 사람에게 알려 주지 마세요.',
        ].join('\n'),
      });
    },
  };
}
