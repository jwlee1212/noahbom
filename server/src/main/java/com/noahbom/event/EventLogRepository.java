package com.noahbom.event;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface EventLogRepository extends JpaRepository<EventLog, Long> {
    long countByUserId(Long userId);

    @Modifying
    @Query("delete from EventLog e where e.userId = :userId")
    int deleteByUserId(Long userId);
}
