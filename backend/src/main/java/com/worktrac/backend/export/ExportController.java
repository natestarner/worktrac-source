package com.worktrac.backend.export;

import com.worktrac.backend.membership.RequiresPermission;
import com.worktrac.backend.membership.Permission;
import com.worktrac.backend.security.CurrentUser;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;

@RestController
public class ExportController {

    private final CsvExportService csvExportService;
    private final CurrentUser currentUser;

    public ExportController(CsvExportService csvExportService, CurrentUser currentUser) {
        this.csvExportService = csvExportService;
        this.currentUser = currentUser;
    }

    @GetMapping("/api/people/{personId}/export.csv")
    @RequiresPermission(personScoped = true)
    public ResponseEntity<byte[]> export(@PathVariable Long personId) {
        return csv(csvExportService.export(currentUser.access(), personId));
    }

    @GetMapping("/api/people/{personId}/body-weights.csv")
    @RequiresPermission(personScoped = true)
    public ResponseEntity<byte[]> exportBodyWeight(@PathVariable Long personId) {
        return csv(csvExportService.exportBodyWeight(currentUser.access(), personId));
    }

    private static ResponseEntity<byte[]> csv(CsvExportService.CsvExport export) {
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(export.filename()).build().toString())
                .body(export.bytes());
    }

    @GetMapping("/api/export/all.zip")
    @RequiresPermission(Permission.EXPORT_ACCOUNT_DATA)
    public ResponseEntity<byte[]> exportAll() {
        CsvExportService.ZipExport export = csvExportService.exportAll(currentUser.access());

        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/zip"))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(export.filename()).build().toString())
                .body(export.content());
    }
}
