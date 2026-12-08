const database = db.getSiblingDB("movierec");

// ==========================================
// Common BSON field definitions
// ==========================================

const movieId = {
    bsonType: "int",
    minimum: 1
};

const count = {
    bsonType: "long",
    minimum: 0
};

const date = {
    bsonType: "date"
};

const rating = {
    bsonType: "double",
    minimum: 0.5,
    maximum: 5
};

const stringArray = {
    bsonType: "array",
    items: { bsonType: "string" }
};

// ==========================================
// Collection creation and validation
// ==========================================

function ensureCollection(name, properties, extraRules = []) {

    const schema = {
        $jsonSchema: {
            bsonType: "object",
            required: Object.keys(properties),
            properties: properties
        }
    };

    const validator = extraRules.length > 0
        ? { $and: [schema, ...extraRules] }
        : schema;

    const options = {
        validator: validator,
        validationLevel: "strict",
        validationAction: "error"
    };

    if (!database.getCollectionNames().includes(name)) {

        database.createCollection(name, options);

        print("[CREATED] " + name);

    } else {

        const result = database.runCommand({
            collMod: name,
            ...options
        });

        if (result.ok !== 1) {
            throw new Error(JSON.stringify(result));
        }

        print("[UPDATED] " + name);
    }
}

// ==========================================
// 1. Movies Metadata
// ==========================================

ensureCollection("movies_metadata", {

    movieId: movieId,

    title: {
        bsonType: "string"
    },

    genres: stringArray,

    year: {
        bsonType: ["int", "null"]
    },

    tmdbId: {
        bsonType: ["int", "null"]
    },

    overview: {
        bsonType: ["string", "null"]
    },

    release_date: {
        bsonType: ["date", "null"]
    },

    vote_average: {
        bsonType: ["double", "null"],
        minimum: 0,
        maximum: 10
    },

    poster_path: {
        bsonType: ["string", "null"]
    },

    backdrop_path: {
        bsonType: ["string", "null"]
    },

    cast: stringArray
});

// ==========================================
// 2. Windowed Statistics
// ==========================================

ensureCollection("windowed_stats", {

    movieId: movieId,
    windowStart: date,
    windowEnd: date,

    ratingCount: {
        bsonType: "long",
        minimum: 1
    },

    averageRating: rating,
    approxDistinctUsers: count,
    updatedAt: date

}, [
    {
        $expr: {
            $gt: ["$windowEnd", "$windowStart"]
        }
    }
]);

// ==========================================
// 3. Trending Alerts
// ==========================================

ensureCollection("trending_alerts", {

    movieId: movieId,
    windowStart: date,
    windowEnd: date,

    ratingCount: {
        bsonType: "long",
        minimum: 51
    },

    averageRating: {
        bsonType: "double",
        minimum: 4,
        maximum: 5
    },

    createdAt: date

}, [
    {
        $expr: {
            $gt: ["$windowEnd", "$windowStart"]
        }
    }
]);

// ==========================================
// 4. Movie Similarities
// ==========================================

ensureCollection("movie_similarities", {

    movieId: movieId,
    similarMovieId: movieId,

    similarityScore: {
        bsonType: "double",
        minimum: 0,
        maximum: 1
    },

    rank: {
        bsonType: "int",
        minimum: 1,
        maximum: 5
    },

    generatedAt: date

}, [
    {
        $expr: {
            $ne: ["$movieId", "$similarMovieId"]
        }
    }
]);

// ==========================================
// 5. Benchmark Results
// ==========================================

ensureCollection("benchmark_results", {

    runId: {
        bsonType: "string",
        minLength: 1
    },

    algorithm: {
        bsonType: "string"
    },

    datasetSize: count,

    parameters: {
        bsonType: "object"
    },

    metrics: {
        bsonType: "object"
    },

    createdAt: date
});

// ==========================================
// 6. Genre Analytics
// ==========================================

ensureCollection("genre_analytics", {

    genre: {
        bsonType: "string",
        minLength: 1
    },

    movieCount: count,
    ratingCount: count,

    averageRating: {
        bsonType: ["double", "null"],
        minimum: 0.5,
        maximum: 5
    },

    updatedAt: date
});

// ==========================================
// 7. Year Analytics
// ==========================================

ensureCollection("year_analytics", {

    year: {
        bsonType: "int"
    },

    movieCount: count,
    ratingCount: count,

    averageRating: {
        bsonType: ["double", "null"],
        minimum: 0.5,
        maximum: 5
    },

    updatedAt: date
});

// ==========================================
// 8. Movie Tags
// ==========================================

ensureCollection("movie_tags", {

    movieId: movieId,

    tags: {
        bsonType: "array",
        maxItems: 5,

        items: {
            bsonType: "object",
            required: ["tag", "count"],

            properties: {

                tag: {
                    bsonType: "string",
                    minLength: 1
                },

                count: {
                    bsonType: "long",
                    minimum: 1
                }
            }
        }
    },

    updatedAt: date
});

// ==========================================
// INDEXES
// ==========================================

// Movies Metadata

database.movies_metadata.createIndex(
    { movieId: 1 },
    { unique: true, name: "uq_movie_id" }
);

database.movies_metadata.createIndex(
    { title: "text" },
    { name: "idx_movie_title" }
);

database.movies_metadata.createIndex(
    { genres: 1 },
    { name: "idx_movie_genres" }
);

database.movies_metadata.createIndex(
    { year: 1 },
    { name: "idx_movie_year" }
);

database.movies_metadata.createIndex(
    {cast: 1},
    {name : "idx_movie_cast"}
);

// Windowed Statistics

database.windowed_stats.createIndex(
    {
        movieId: 1,
        windowStart: 1,
        windowEnd: 1
    },
    {
        unique: true,
        name: "uq_movie_window"
    }
);

database.windowed_stats.createIndex(
    {
        windowEnd: -1,
        ratingCount: -1
    },
    {
        name: "idx_window_trending"
    }
);

// Trending Alerts

database.trending_alerts.createIndex(
    {
        movieId: 1,
        windowStart: 1,
        windowEnd: 1
    },
    {
        unique: true,
        name: "uq_trending_alert"
    }
);

database.trending_alerts.createIndex(
    { createdAt: -1 },
    { name: "idx_alert_created_at" }
);

// Movie Similarities

database.movie_similarities.createIndex(
    {
        movieId: 1,
        similarMovieId: 1
    },
    {
        unique: true,
        name: "uq_movie_similarity"
    }
);

database.movie_similarities.createIndex(
    {
        movieId: 1,
        rank: 1
    },
    {
        name: "idx_movie_recommendations"
    }
);

// Benchmark Results

database.benchmark_results.createIndex(
    { runId: 1 },
    {
        unique: true,
        name: "uq_benchmark_run"
    }
);

database.benchmark_results.createIndex(
    {
        algorithm: 1,
        createdAt: -1
    },
    {
        name: "idx_benchmark_algorithm"
    }
);

// Genre Analytics

database.genre_analytics.createIndex(
    { genre: 1 },
    {
        unique: true,
        name: "uq_genre"
    }
);

// Year Analytics

database.year_analytics.createIndex(
    { year: 1 },
    {
        unique: true,
        name: "uq_year"
    }
);

// Movie Tags

database.movie_tags.createIndex(
    { movieId: 1 },
    {
        unique: true,
        name: "uq_movie_tags"
    }
);

// ==========================================
// Initialization Summary
// ==========================================

print("\nMongoDB initialization completed.");
print("Database: " + database.getName());

database.getCollectionNames().sort().forEach(name => {

    print(
        name +
        " | Indexes: " +
        database.getCollection(name).getIndexes().length
    );

});