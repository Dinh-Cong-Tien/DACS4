# Build context: thư mục gốc LCMS (xem docker-compose.yml) vì backend đóng gói SQL từ ../database
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /src
COPY database ./database
COPY backend/pom.xml ./backend/pom.xml
RUN mvn -f backend/pom.xml -B -q dependency:go-offline || true
COPY backend ./backend
RUN mvn -f backend/pom.xml -B -q -DskipTests package

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /src/backend/target/lcms-server.jar app.jar
EXPOSE 8080 9090
ENV JAVA_TOOL_OPTIONS="-Dfile.encoding=UTF-8"
ENTRYPOINT ["java", "-jar", "app.jar"]
