package com.noahbom.web;

import com.noahbom.config.NoahbomProperties;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 앱을 빌드해서 서버 하나로 띄울 때(/rooms/3, /reset-password 같은 주소를 새로고침해도)
 * index.html을 돌려준다. /api 와 파일(점이 들어간 경로)은 건드리지 않는다.
 */
@Component
public class SpaFallbackFilter extends OncePerRequestFilter {
    private final Path index;

    public SpaFallbackFilter(NoahbomProperties props) {
        this.index = Path.of(props.web().dist(), "index.html");
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!"GET".equals(request.getMethod())) return true;
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (path.equals("/") || path.startsWith("/api/") || path.equals("/api") || path.startsWith("/error")) return true;
        String last = path.substring(path.lastIndexOf('/') + 1);
        if (last.contains(".")) return true;
        return !Files.isRegularFile(index);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        request.getRequestDispatcher("/index.html").forward(request, response);
    }
}
