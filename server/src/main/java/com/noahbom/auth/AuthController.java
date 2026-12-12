package com.noahbom.auth;

import com.noahbom.auth.AuthDtos.ForgotRequest;
import com.noahbom.auth.AuthDtos.LoginRequest;
import com.noahbom.auth.AuthDtos.MeResponse;
import com.noahbom.auth.AuthDtos.MessageResponse;
import com.noahbom.auth.AuthDtos.ResetRequest;
import com.noahbom.auth.AuthDtos.SignupRequest;
import com.noahbom.auth.AuthDtos.ValidResponse;
import com.noahbom.user.User;
import com.noahbom.user.UserDto;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    private final SessionService sessions;
    private final CurrentUser currentUser;

    public AuthController(AuthService auth, SessionService sessions, CurrentUser currentUser) {
        this.auth = auth;
        this.sessions = sessions;
        this.currentUser = currentUser;
    }

    /** 로그인 상태. 처음 부를 때 CSRF 쿠키도 함께 내려간다. */
    @GetMapping("/me")
    public MeResponse me() {
        return new MeResponse(currentUser.find().map(UserDto::of).orElse(null));
    }

    @PostMapping("/signup")
    @ResponseStatus(HttpStatus.CREATED)
    public MeResponse signup(@Valid @RequestBody SignupRequest req, HttpServletRequest request, HttpServletResponse response) {
        User u = auth.signup(req);
        sessions.establish(u, false, request, response);
        return new MeResponse(UserDto.of(u));
    }

    @PostMapping("/login")
    public MeResponse login(@Valid @RequestBody LoginRequest req, HttpServletRequest request, HttpServletResponse response) {
        User u = auth.authenticate(req.email(), req.password());
        sessions.establish(u, req.remember(), request, response);
        return new MeResponse(UserDto.of(u));
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(HttpServletRequest request, HttpServletResponse response) {
        sessions.clear(request, response);
    }

    @PostMapping("/password/forgot")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public MessageResponse forgot(@Valid @RequestBody ForgotRequest req) {
        auth.requestReset(req.email());
        return new MessageResponse("메일을 보냈어요. 30분 안에 메일 속 링크를 눌러 주세요");
    }

    @GetMapping("/password/reset/check")
    public ValidResponse check(@RequestParam(required = false) String token) {
        return new ValidResponse(auth.resetTokenValid(token));
    }

    @PostMapping("/password/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reset(@Valid @RequestBody ResetRequest req, HttpServletRequest request, HttpServletResponse response) {
        User u = auth.resetPassword(req.token(), req.password());
        sessions.invalidateAll(u.getId(), null);
        sessions.clear(request, response);
    }
}
