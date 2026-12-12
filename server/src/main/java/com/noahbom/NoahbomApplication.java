package com.noahbom;

import com.noahbom.config.NoahbomProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(NoahbomProperties.class)
public class NoahbomApplication {
    public static void main(String[] args) {
        SpringApplication.run(NoahbomApplication.class, args);
    }
}
