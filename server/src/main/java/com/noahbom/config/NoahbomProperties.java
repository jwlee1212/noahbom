package com.noahbom.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** application.yml 의 noahbom.* 설정. */
@ConfigurationProperties(prefix = "noahbom")
public record NoahbomProperties(String baseUrl, Web web, Mail mail, Limits limits, Session session) {

    public record Web(String dist) {}

    public record Mail(String mode, String from, boolean devMailbox) {}

    public record Limits(int roomsPerUser, int roomBytes, int sharesPerRoom) {}

    public record Session(int rememberDays) {}
}
