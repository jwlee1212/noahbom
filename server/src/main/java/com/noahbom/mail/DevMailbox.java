package com.noahbom.mail;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedDeque;
import org.springframework.stereotype.Component;

/** 개발 모드에서 보낸 메일을 최근 50통까지 기억한다(/api/dev/mails). */
@Component
public class DevMailbox {
    public record Mail(String to, String subject, String body, Instant sentAt) {}

    private static final int LIMIT = 50;
    private final Deque<Mail> mails = new ConcurrentLinkedDeque<>();

    public void add(Mail m) {
        mails.addFirst(m);
        while (mails.size() > LIMIT) mails.pollLast();
    }

    public List<Mail> list() {
        return new ArrayList<>(mails);
    }
}
