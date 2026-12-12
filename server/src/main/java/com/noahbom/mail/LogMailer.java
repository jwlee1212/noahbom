package com.noahbom.mail;

import com.noahbom.config.NoahbomProperties;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "noahbom.mail.mode", havingValue = "log", matchIfMissing = true)
public class LogMailer implements Mailer {
    private static final Logger log = LoggerFactory.getLogger(LogMailer.class);
    private final DevMailbox mailbox;
    private final NoahbomProperties props;

    public LogMailer(DevMailbox mailbox, NoahbomProperties props) {
        this.mailbox = mailbox;
        this.props = props;
    }

    @Override
    public void send(String to, String subject, String body) {
        log.info("[메일 · 개발 모드라 실제로 보내지 않음] 받는 사람={} 제목={}\n{}", to, subject, body);
        if (props.mail().devMailbox()) mailbox.add(new DevMailbox.Mail(to, subject, body, Instant.now()));
    }
}
