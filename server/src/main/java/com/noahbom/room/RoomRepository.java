package com.noahbom.room;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface RoomRepository extends JpaRepository<Room, Long> {
    List<Room> findByOwnerIdOrderByUpdatedAtDesc(Long ownerId);

    Optional<Room> findByIdAndOwnerId(Long id, Long ownerId);

    long countByOwnerId(Long ownerId);

    @Modifying
    @Query("delete from Room r where r.ownerId = :ownerId")
    int deleteByOwnerId(Long ownerId);
}
