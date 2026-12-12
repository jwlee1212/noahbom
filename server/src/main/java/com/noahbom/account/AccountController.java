package com.noahbom.account;

import com.noahbom.account.AccountDtos.AccountResponse;
import com.noahbom.account.AccountDtos.ChangePasswordRequest;
import com.noahbom.account.AccountDtos.UpdateAccountRequest;
import com.noahbom.account.AccountDtos.WithdrawRequest;
import com.noahbom.auth.AuthService;
import com.noahbom.auth.CurrentUser;
import com.noahbom.auth.SessionService;
import com.noahbom.common.ApiException;
import com.noahbom.user.User;
import com.noahbom.user.UserDto;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/account")
public class AccountController {
    private final AccountService accounts;
    private final AuthService auth;
    private final SessionService sessions;
    private final CurrentUser currentUser;

    public AccountController(AccountService accounts, AuthService auth, SessionService sessions, CurrentUser currentUser) {
        this.accounts = accounts;
        this.auth = auth;
        this.sessions = sessions;
        this.currentUser = currentUser;
    }

    @GetMapping
    public AccountResponse get() {
        User u = currentUser.require();
        return new AccountResponse(UserDto.of(u), accounts.stats(u));
    }

    @PatchMapping
    public AccountResponse update(@Valid @RequestBody UpdateAccountRequest req) {
        User u = accounts.update(currentUser.require(), req.nickname(), req.researchConsent());
        return new AccountResponse(UserDto.of(u), accounts.stats(u));
    }

    /** 비밀번호를 바꾸면 지금 기기만 남기고 다른 기기는 로그아웃된다. */
    @PostMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@Valid @RequestBody ChangePasswordRequest req, HttpServletRequest request) {
        User u = currentUser.require();
        auth.changePassword(u, req.currentPassword(), req.newPassword());
        sessions.invalidateAll(u.getId(), sessions.currentSessionId(request));
    }

    @GetMapping("/export")
    public ResponseEntity<Map<String, Object>> export() {
        User u = currentUser.require();
        String file = "noahbom-" + LocalDate.now(ZoneId.of("Asia/Seoul")) + ".json";
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file).build().toString())
                .body(accounts.export(u));
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void withdraw(@Valid @RequestBody WithdrawRequest req, HttpServletRequest request, HttpServletResponse response) {
        User u = currentUser.require();
        if (!auth.passwordMatches(u, req.password())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "WRONG_PASSWORD", "비밀번호가 맞지 않아요", Map.of("field", "password"));
        }
        Long id = u.getId();
        accounts.withdraw(u);
        sessions.invalidateAll(id, null);
        sessions.clear(request, response);
    }
}
