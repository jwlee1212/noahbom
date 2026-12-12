package com.noahbom.account;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.noahbom.account.AccountDtos.Stats;
import com.noahbom.auth.PasswordResetTokenRepository;
import com.noahbom.event.EventLogRepository;
import com.noahbom.room.Room;
import com.noahbom.room.RoomRepository;
import com.noahbom.share.ShareLink;
import com.noahbom.share.ShareLinkRepository;
import com.noahbom.user.User;
import com.noahbom.user.UserRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountService {
    private final UserRepository users;
    private final RoomRepository rooms;
    private final ShareLinkRepository shares;
    private final EventLogRepository events;
    private final PasswordResetTokenRepository resetTokens;
    private final ObjectMapper mapper;

    public AccountService(UserRepository users, RoomRepository rooms, ShareLinkRepository shares, EventLogRepository events,
                          PasswordResetTokenRepository resetTokens, ObjectMapper mapper) {
        this.users = users;
        this.rooms = rooms;
        this.shares = shares;
        this.events = events;
        this.resetTokens = resetTokens;
        this.mapper = mapper;
    }

    @Transactional(readOnly = true)
    public Stats stats(User u) {
        return new Stats(rooms.countByOwnerId(u.getId()), shares.countByOwnerIdAndRevokedAtIsNull(u.getId()), events.countByUserId(u.getId()));
    }

    @Transactional
    public User update(User u, String nickname, Boolean researchConsent) {
        if (nickname != null) u.setNickname(nickname.trim());
        if (researchConsent != null) u.setResearchConsent(researchConsent);
        return users.save(u);
    }

    /** 내 데이터 내려받기: 계정 정보와 모든 방, 켜져 있는 공유 링크. */
    @Transactional(readOnly = true)
    public Map<String, Object> export(User u) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("exportedAt", Instant.now());
        Map<String, Object> account = new LinkedHashMap<>();
        account.put("email", u.getEmail());
        account.put("nickname", u.getNickname());
        account.put("createdAt", u.getCreatedAt());
        account.put("termsAgreedAt", u.getTermsAgreedAt());
        account.put("researchConsent", u.isResearchConsent());
        account.put("lastLoginAt", u.getLastLoginAt());
        out.put("account", account);
        List<Map<String, Object>> roomList = new ArrayList<>();
        for (Room r : rooms.findByOwnerIdOrderByUpdatedAtDesc(u.getId())) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", r.getName());
            m.put("createdAt", r.getCreatedAt());
            m.put("updatedAt", r.getUpdatedAt());
            m.put("data", read(r.getData()));
            roomList.add(m);
        }
        out.put("rooms", roomList);
        List<Map<String, Object>> shareList = new ArrayList<>();
        for (ShareLink s : shares.findByOwnerIdOrderByCreatedAtDesc(u.getId())) {
            if (!s.active()) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("title", s.getTitle());
            m.put("token", s.getToken());
            m.put("createdAt", s.getCreatedAt());
            shareList.add(m);
        }
        out.put("shares", shareList);
        out.put("researchEvents", events.countByUserId(u.getId()));
        return out;
    }

    private Object read(String json) {
        try {
            return mapper.readTree(json);
        } catch (Exception e) {
            return json;
        }
    }

    /** 회원탈퇴: 계정과 모든 데이터를 바로 지운다(보관하지 않음). */
    @Transactional
    public void withdraw(User u) {
        Long id = u.getId();
        events.deleteByUserId(id);
        shares.deleteByOwnerId(id);
        rooms.deleteByOwnerId(id);
        resetTokens.deleteByUserId(id);
        users.delete(u);
    }
}
