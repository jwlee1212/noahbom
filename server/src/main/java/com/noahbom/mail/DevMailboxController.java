package com.noahbom.mail;

import com.noahbom.common.ApiException;
import com.noahbom.config.NoahbomProperties;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** 개발 모드 전용 메일함. 운영(dev-mailbox: false)에서는 404. */
@RestController
public class DevMailboxController {
    private final DevMailbox mailbox;
    private final NoahbomProperties props;

    public DevMailboxController(DevMailbox mailbox, NoahbomProperties props) {
        this.mailbox = mailbox;
        this.props = props;
    }

    @GetMapping("/api/dev/mails")
    public List<DevMailbox.Mail> mails() {
        if (!props.mail().devMailbox()) throw ApiException.notFound("찾을 수 없어요");
        return mailbox.list();
    }
}
