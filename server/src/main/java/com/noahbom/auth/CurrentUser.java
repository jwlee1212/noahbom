package com.noahbom.auth;

import com.noahbom.common.ApiException;
import com.noahbom.user.User;
import com.noahbom.user.UserRepository;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/** 지금 요청의 로그인 사용자. */
@Component
public class CurrentUser {
    private final UserRepository users;

    public CurrentUser(UserRepository users) {
        this.users = users;
    }

    public Optional<Long> id() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a == null || !a.isAuthenticated() || a instanceof AnonymousAuthenticationToken) return Optional.empty();
        try {
            return Optional.of(Long.parseLong(a.getName()));
        } catch (NumberFormatException e) {
            return Optional.empty();
        }
    }

    public Optional<User> find() {
        return id().flatMap(users::findById);
    }

    public User require() {
        return find().orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "다시 로그인해 주세요"));
    }
}
