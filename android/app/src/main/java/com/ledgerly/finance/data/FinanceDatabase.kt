package com.ledgerly.finance.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.Index
import androidx.room.migration.Migration
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.sqlite.db.SupportSQLiteDatabase

@Entity(tableName = "encrypted_snapshot")
data class EncryptedSnapshotEntity(
    @PrimaryKey val id: Int = 1,
    val iv: ByteArray,
    val ciphertext: ByteArray,
    val fetchedAt: Long,
)

@Dao
interface SnapshotDao {
    @Query("SELECT * FROM encrypted_snapshot WHERE id = 1")
    suspend fun get(): EncryptedSnapshotEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(snapshot: EncryptedSnapshotEntity)

    @Query("DELETE FROM encrypted_snapshot")
    suspend fun clear()
}

@Entity(tableName = "encrypted_outbox", indices = [Index("queuedAt")])
data class EncryptedOutboxEntity(
    @PrimaryKey val id: String,
    val iv: ByteArray,
    val ciphertext: ByteArray,
    val queuedAt: Long,
)

@Dao
interface OutboxDao {
    @Query("SELECT * FROM encrypted_outbox ORDER BY queuedAt")
    suspend fun getAll(): List<EncryptedOutboxEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(transaction: EncryptedOutboxEntity)

    @Query("DELETE FROM encrypted_outbox WHERE id = :id")
    suspend fun delete(id: String)
}

@Database(
    entities = [EncryptedSnapshotEntity::class, EncryptedOutboxEntity::class],
    version = 2,
    exportSchema = true,
)
abstract class FinanceDatabase : RoomDatabase() {
    abstract fun snapshotDao(): SnapshotDao
    abstract fun outboxDao(): OutboxDao

    companion object {
        private val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS encrypted_outbox (
                        id TEXT NOT NULL PRIMARY KEY,
                        iv BLOB NOT NULL,
                        ciphertext BLOB NOT NULL,
                        queuedAt INTEGER NOT NULL
                    )
                    """.trimIndent(),
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_encrypted_outbox_queuedAt ON encrypted_outbox(queuedAt)")
            }
        }

        @Volatile
        private var instance: FinanceDatabase? = null

        fun get(context: Context): FinanceDatabase = instance ?: synchronized(this) {
            instance ?: Room.databaseBuilder(
                context.applicationContext,
                FinanceDatabase::class.java,
                "ledgerly.db",
            ).addMigrations(MIGRATION_1_2).build().also { instance = it }
        }
    }
}
