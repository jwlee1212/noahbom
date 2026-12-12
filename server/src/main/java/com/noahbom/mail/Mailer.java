package com.noahbom.mail;

/** 메일 보내기. 개발 모드는 로그로, 운영은 SMTP로. */
public interface Mailer {
    void send(String to, String subject, String body);
}
