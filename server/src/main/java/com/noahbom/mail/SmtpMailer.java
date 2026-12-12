package com.noahbom.mail;

import com.noahbom.config.NoahbomProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "noahbom.mail.mode", havingValue = "smtp")
public class SmtpMailer implements Mailer {
    private static final Logger log = LoggerFactory.getLogger(SmtpMailer.class);
    private final JavaMailSender sender;
    private final NoahbomProperties props;

    public SmtpMailer(JavaMailSender sender, NoahbomProperties props) {
        this.sender = sender;
        this.props = props;
    }

    @Override
    public void send(String to, String subject, String body) {
        SimpleMailMessage m = new SimpleMailMessage();
        m.setFrom(props.mail().from());
        m.setTo(to);
        m.setSubject(subject);
        m.setText(body);
        try {
            sender.send(m);
        } catch (MailException e) {
            // 메일 실패를 사용자에게 드러내면 가입 여부가 새어 나갈 수 있어 로그로만 남긴다.
            log.error("메일을 보내지 못했어요: {}", subject, e);
        }
    }
}
