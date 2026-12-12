package com.noahbom.event;

import com.fasterxml.jackson.databind.JsonNode;
import com.noahbom.auth.CurrentUser;
import com.noahbom.user.User;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class EventController {
    public record EventIn(@NotBlank @Size(max = 40) String type, Long at, JsonNode data) {}

    public record EventBatch(@Size(max = 64) String anonId, @Size(max = 64) String sessionId, boolean consent,
                             @NotNull @Size(max = 50) List<@Valid EventIn> events) {}

    public record Stored(int stored) {}

    private final EventLogRepository logs;
    private final CurrentUser currentUser;
    private final Clock clock = Clock.systemUTC();

    public EventController(EventLogRepository logs, CurrentUser currentUser) {
        this.logs = logs;
        this.currentUser = currentUser;
    }

    /**
     * 로그인 사용자는 설정의 실험 참여 동의를, 로그인하지 않은 사용자는 앱이 보낸 동의 값을 따른다.
     * 동의하지 않았으면 아무것도 저장하지 않는다.
     */
    @PostMapping("/api/events")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Transactional
    public Stored collect(@Valid @RequestBody EventBatch batch) {
        Optional<User> user = currentUser.find();
        boolean consent = user.map(User::isResearchConsent).orElse(batch.consent());
        if (!consent) return new Stored(0);
        Instant now = clock.instant();
        List<EventLog> out = new ArrayList<>();
        for (EventIn e : batch.events()) {
            String data = e.data() == null || e.data().isNull() ? null : e.data().toString();
            if (data != null && data.length() > 1000) data = null;
            Instant at = e.at() == null ? now : Instant.ofEpochMilli(e.at());
            out.add(new EventLog(user.map(User::getId).orElse(null), batch.anonId(), batch.sessionId(), e.type(), data, at, now));
        }
        logs.saveAll(out);
        return new Stored(out.size());
    }
}
