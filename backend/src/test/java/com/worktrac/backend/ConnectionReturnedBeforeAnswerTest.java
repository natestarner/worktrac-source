package com.worktrac.backend;

import com.worktrac.backend.email.EmailService;
import com.worktrac.backend.person.PersonRepository;
import com.worktrac.backend.support.AbstractIntegrationTest;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.orm.jpa.EntityManagerHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;

// A request keeps its EntityManager until its answer is written (open-in-view), and that must not keep a
// database connection too: ten phones on slow signals would hold all ten while the database did nothing
// (application.yml, handling_mode). Each test is one request between its last query and the end of its
// answer, with the EntityManager bound to the thread exactly as OpenEntityManagerInViewInterceptor does.
@SpringBootTest
class ConnectionReturnedBeforeAnswerTest extends AbstractIntegrationTest {

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry registry) {
        registerDatasource(registry, ConnectionReturnedBeforeAnswerTest.class);
        // The two jobs that run every few seconds would borrow a connection while the pool is being counted.
        registry.add("app.access.invalidation-poll-interval", () -> "PT1H");
        registry.add("app.outbox.poll-interval", () -> "PT1H");
    }

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private PersonRepository people;

    @Autowired
    private HikariDataSource dataSource;

    @MockitoBean
    private EmailService emailService;

    private EntityManager entityManager;

    @BeforeEach
    void theRequestStarts() {
        entityManager = entityManagerFactory.createEntityManager();
        TransactionSynchronizationManager.bindResource(entityManagerFactory, new EntityManagerHolder(entityManager));
    }

    @AfterEach
    void theAnswerIsWritten() {
        TransactionSynchronizationManager.unbindResource(entityManagerFactory);
        entityManager.close();
    }

    @Test
    void afterATransaction() {
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            people.count();
            assertEquals(1, busy(), "the transaction itself runs on one connection");
        });

        assertEquals(0, busy(), "still held after the transaction, while the answer is being written");
    }

    @Test
    void afterAQueryOutsideOne() {
        entityManager.createQuery("SELECT COUNT(p) FROM Person p").getSingleResult();

        assertEquals(0, busy(), "still held after the query, while the answer is being written");
    }

    private int busy() {
        return dataSource.getHikariPoolMXBean().getActiveConnections();
    }
}
